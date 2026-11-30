package messaging

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"sync"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

// Event é o envelope comum a todos os serviços.
type Event struct {
	Type       string          `json:"type"`
	OccurredAt time.Time       `json:"occurredAt"`
	Source     string          `json:"source"`
	Data       json.RawMessage `json:"data"`
}

type Handler func(ctx context.Context, data json.RawMessage) error

type Broker struct {
	conn     *amqp.Connection
	pubCh    *amqp.Channel
	mu       sync.Mutex
	exchange string
	source   string
	log      *slog.Logger
}

func Connect(url, exchange, source string, log *slog.Logger) (*Broker, error) {
	var lastErr error
	for attempt := 1; attempt <= 10; attempt++ {
		conn, err := amqp.Dial(url)
		if err == nil {
			ch, err := conn.Channel()
			if err == nil {
				if err = ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err == nil {
					log.Info("ligação ao RabbitMQ estabelecida")
					return &Broker{conn: conn, pubCh: ch, exchange: exchange, source: source, log: log}, nil
				}
			}
			conn.Close()
		}
		lastErr = err
		log.Warn("RabbitMQ indisponível, nova tentativa", "attempt", attempt, "err", fmt.Sprint(err))
		time.Sleep(3 * time.Second)
	}
	return nil, fmt.Errorf("não foi possível ligar ao RabbitMQ: %w", lastErr)
}

// Publish envia um evento persistente para a exchange do tipo topic.
func (b *Broker) Publish(ctx context.Context, routingKey string, payload any) {
	data, err := json.Marshal(payload)
	if err != nil {
		b.log.Error("evento inválido", "routingKey", routingKey, "err", err.Error())
		return
	}
	body, _ := json.Marshal(Event{Type: routingKey, OccurredAt: time.Now().UTC(), Source: b.source, Data: data})

	b.mu.Lock()
	defer b.mu.Unlock()
	err = b.pubCh.PublishWithContext(ctx, b.exchange, routingKey, false, false, amqp.Publishing{
		ContentType:  "application/json",
		DeliveryMode: amqp.Persistent,
		Body:         body,
	})
	if err != nil {
		b.log.Error("falha ao publicar evento", "routingKey", routingKey, "err", err.Error())
		return
	}
	b.log.Info("evento publicado", "routingKey", routingKey)
}

// Consume liga uma fila durável própria do serviço às routing keys indicadas.
func (b *Broker) Consume(queue string, handlers map[string]Handler) error {
	ch, err := b.conn.Channel()
	if err != nil {
		return err
	}
	if _, err := ch.QueueDeclare(queue, true, false, false, false, nil); err != nil {
		return err
	}
	for key := range handlers {
		if err := ch.QueueBind(queue, key, b.exchange, false, nil); err != nil {
			return err
		}
	}
	if err := ch.Qos(10, 0, false); err != nil {
		return err
	}
	deliveries, err := ch.Consume(queue, "", false, false, false, false, nil)
	if err != nil {
		return err
	}

	go func() {
		for d := range deliveries {
			b.handle(d, handlers)
		}
		b.log.Warn("canal de consumo do RabbitMQ fechado")
	}()
	return nil
}

func (b *Broker) handle(d amqp.Delivery, handlers map[string]Handler) {
	var event Event
	err := json.Unmarshal(d.Body, &event)
	if err == nil {
		handler, ok := handlers[d.RoutingKey]
		if !ok {
			err = fmt.Errorf("sem handler para %s", d.RoutingKey)
		} else {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			err = handler(ctx, event.Data)
			cancel()
		}
	}
	if err != nil {
		requeue := !d.Redelivered
		_ = d.Nack(false, requeue)
		b.log.Error("falha ao processar evento", "routingKey", d.RoutingKey, "err", err.Error(), "requeue", requeue)
		return
	}
	_ = d.Ack(false)
	b.log.Info("evento processado", "routingKey", d.RoutingKey)
}

func (b *Broker) Close() {
	if b.pubCh != nil {
		_ = b.pubCh.Close()
	}
	if b.conn != nil {
		_ = b.conn.Close()
	}
}
