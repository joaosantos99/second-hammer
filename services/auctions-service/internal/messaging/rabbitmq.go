package messaging

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/url"
	"sync/atomic"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	retryDelay     = 3 * time.Second
	dialTimeout    = 5 * time.Second
	confirmTimeout = 5 * time.Second
	heartbeat      = 10 * time.Second
	drainTimeout   = 5 * time.Second
	maxPending     = 10000
	maxBatch       = 100

	// Uma falha a tratar um evento (p. ex. base de dados em failover) é repetida com
	// intervalo. Ao fim de deliveryLimit tentativas, o evento passa para a fila .dead.
	redeliveryDelay = 5 * time.Second
	deliveryLimit   = 20
)

// Event é o envelope comum a todos os serviços.
type Event struct {
	Type       string          `json:"type"`
	OccurredAt time.Time       `json:"occurredAt"`
	Source     string          `json:"source"`
	Data       json.RawMessage `json:"data"`
}

type Handler func(ctx context.Context, data json.RawMessage) error

type outgoing struct {
	routingKey string
	body       []byte
}

// Broker mantém uma ligação ao cluster RabbitMQ. Se a ligação cair, tenta o nó seguinte e
// recria o consumidor. Os eventos por confirmar ficam em memória e são reenviados.
type Broker struct {
	urls     []string
	exchange string
	queue    string
	source   string
	log      *slog.Logger

	pending   chan outgoing
	batch     []outgoing // retirados de pending mas ainda não confirmados; só usado por run
	connected atomic.Bool
	stop      chan struct{}
	done      chan struct{}
}

func New(urls []string, exchange, queue, source string, log *slog.Logger) *Broker {
	return &Broker{
		urls: urls, exchange: exchange, queue: queue, source: source, log: log,
		pending: make(chan outgoing, maxPending),
		stop:    make(chan struct{}),
		done:    make(chan struct{}),
	}
}

// Start liga em segundo plano, pelo que o serviço arranca mesmo sem RabbitMQ.
func (b *Broker) Start(handlers map[string]Handler) {
	go b.run(handlers)
}

func (b *Broker) Connected() bool { return b.connected.Load() }

// Publish coloca o evento na fila de envio e não bloqueia o pedido em curso.
func (b *Broker) Publish(_ context.Context, routingKey string, payload any) {
	data, err := json.Marshal(payload)
	if err != nil {
		b.log.Error("evento inválido", "routingKey", routingKey, "err", err.Error())
		return
	}
	body, _ := json.Marshal(Event{Type: routingKey, OccurredAt: time.Now().UTC(), Source: b.source, Data: data})
	select {
	case b.pending <- outgoing{routingKey: routingKey, body: body}:
	default:
		b.log.Error("evento descartado: demasiados eventos por confirmar", "routingKey", routingKey, "data", string(data))
	}
}

// Close espera pelo envio dos eventos pendentes, até drainTimeout, e termina a ligação.
func (b *Broker) Close() {
	close(b.stop)
	select {
	case <-b.done:
	case <-time.After(drainTimeout + confirmTimeout):
	}
	if n := len(b.pending) + len(b.batch); n > 0 {
		b.log.Error("eventos perdidos ao terminar", "count", n)
	}
}

func (b *Broker) run(handlers map[string]Handler) {
	defer close(b.done)
	// Começar num nó aleatório distribui as réplicas do serviço pelos nós do cluster.
	next := rand.IntN(len(b.urls))
	for {
		address := b.urls[next%len(b.urls)]
		next++
		node := "?"
		if u, err := url.Parse(address); err == nil {
			node = u.Hostname()
		}

		err := b.session(address, node, handlers)
		b.connected.Store(false)
		if err == nil {
			return
		}
		b.log.Warn("RabbitMQ indisponível, a religar", "node", node, "err", err.Error())

		select {
		case <-b.stop:
			return
		case <-time.After(retryDelay):
		}
	}
}

// session dura enquanto a ligação estiver ativa. Só devolve nil quando o serviço termina.
func (b *Broker) session(address, node string, handlers map[string]Handler) error {
	conn, err := amqp.DialConfig(address, amqp.Config{
		Heartbeat: heartbeat,
		Locale:    "en_US",
		Dial:      amqp.DefaultDial(dialTimeout),
	})
	if err != nil {
		return err
	}
	defer conn.Close()

	pub, err := conn.Channel()
	if err != nil {
		return err
	}
	if err := pub.ExchangeDeclare(b.exchange, "topic", true, false, false, false, nil); err != nil {
		return err
	}
	if err := pub.Confirm(false); err != nil {
		return err
	}
	pubClosed := pub.NotifyClose(make(chan *amqp.Error, 1))

	consumerDone, err := b.consume(conn, handlers)
	if err != nil {
		return err
	}

	b.connected.Store(true)
	b.log.Info("ligação ao RabbitMQ estabelecida", "node", node)

	for {
		if len(b.batch) == 0 {
			select {
			case event := <-b.pending:
				b.batch = append(b.batch, event)
			case <-pubClosed:
				return errors.New("canal de publicação fechado")
			case <-consumerDone:
				return errors.New("canal de consumo fechado")
			case <-b.stop:
				return b.drain(pub)
			}
		}
		if err := b.sendBatch(pub); err != nil {
			return err
		}
	}
}

func (b *Broker) drain(ch *amqp.Channel) error {
	deadline := time.Now().Add(drainTimeout)
	for (len(b.pending) > 0 || len(b.batch) > 0) && time.Now().Before(deadline) {
		if err := b.sendBatch(ch); err != nil {
			return err
		}
	}
	return nil
}

// sendBatch envia os eventos em espera e só os esquece depois de confirmados pelo broker.
// Em caso de dúvida são reenviados: a entrega é "pelo menos uma vez".
func (b *Broker) sendBatch(ch *amqp.Channel) error {
	for len(b.batch) < maxBatch && len(b.pending) > 0 {
		b.batch = append(b.batch, <-b.pending)
	}

	ctx, cancel := context.WithTimeout(context.Background(), confirmTimeout)
	defer cancel()

	confirms := make([]*amqp.DeferredConfirmation, 0, len(b.batch))
	for _, event := range b.batch {
		confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, b.exchange, event.routingKey, false, false, amqp.Publishing{
			ContentType:  "application/json",
			DeliveryMode: amqp.Persistent,
			Body:         event.body,
		})
		if err != nil {
			return err
		}
		confirms = append(confirms, confirm)
	}
	for _, confirm := range confirms {
		acked, err := confirm.WaitContext(ctx)
		if err != nil {
			return err
		}
		if !acked {
			return errors.New("evento recusado pelo broker")
		}
	}
	for _, event := range b.batch {
		b.log.Info("evento publicado", "routingKey", event.routingKey)
	}
	b.batch = nil
	return nil
}

// consume liga a fila durável do serviço, replicada pelos nós do cluster (quorum queue), às
// routing keys indicadas. O canal devolvido é fechado quando o consumo termina.
func (b *Broker) consume(conn *amqp.Connection, handlers map[string]Handler) (<-chan struct{}, error) {
	ch, err := conn.Channel()
	if err != nil {
		return nil, err
	}

	deadExchange, deadQueue := b.exchange+".dead", b.queue+".dead"
	if err := ch.ExchangeDeclare(deadExchange, "direct", true, false, false, false, nil); err != nil {
		return nil, err
	}
	if _, err := ch.QueueDeclare(deadQueue, true, false, false, false, amqp.Table{"x-queue-type": "quorum"}); err != nil {
		return nil, err
	}
	if err := ch.QueueBind(deadQueue, b.queue, deadExchange, false, nil); err != nil {
		return nil, err
	}
	if _, err := ch.QueueDeclare(b.queue, true, false, false, false, amqp.Table{
		"x-queue-type":              "quorum",
		"x-delivery-limit":          deliveryLimit,
		"x-dead-letter-exchange":    deadExchange,
		"x-dead-letter-routing-key": b.queue,
	}); err != nil {
		return nil, err
	}
	for key := range handlers {
		if err := ch.QueueBind(b.queue, key, b.exchange, false, nil); err != nil {
			return nil, err
		}
	}
	if err := ch.Qos(10, 0, false); err != nil {
		return nil, err
	}
	deliveries, err := ch.Consume(b.queue, "", false, false, false, false, nil)
	if err != nil {
		return nil, err
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		for d := range deliveries {
			b.handle(d, handlers)
		}
	}()
	return done, nil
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
		b.log.Error("falha ao processar evento", "routingKey", d.RoutingKey, "err", err.Error())
		time.AfterFunc(redeliveryDelay, func() { _ = d.Nack(false, true) })
		return
	}
	// Se o canal já tiver fechado, o RabbitMQ volta a entregar o evento.
	if err := d.Ack(false); err != nil {
		b.log.Warn("evento processado mas não confirmado", "routingKey", d.RoutingKey, "err", err.Error())
		return
	}
	b.log.Info("evento processado", "routingKey", d.RoutingKey)
}
