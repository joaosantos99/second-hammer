package messaging

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"secondhammer/auctions-service/internal/models"
)

const maxBatch = 100

// Outbox aplica o padrão com o mesmo nome: o evento é gravado na mesma transação que os dados e
// enviado depois. Se o serviço ou o RabbitMQ falharem entretanto, o evento continua na tabela
// até ser confirmado.
type Outbox struct {
	db     *pgxpool.Pool
	source string
	log    *slog.Logger
	wake   chan struct{}
}

func NewOutbox(db *pgxpool.Pool, source string, log *slog.Logger) *Outbox {
	return &Outbox{db: db, source: source, log: log, wake: make(chan struct{}, 1)}
}

func (o *Outbox) Enqueue(ctx context.Context, tx pgx.Tx, routingKey string, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	message, err := json.Marshal(Event{
		ID: rand.Text(), Type: routingKey, OccurredAt: time.Now().UTC(), Source: o.source, Data: data,
	})
	if err != nil {
		return err
	}
	return models.AddOutboxEvent(ctx, tx, routingKey, message)
}

// Wake é chamado depois do commit, para enviar sem esperar pelo próximo ciclo.
func (o *Outbox) Wake() {
	select {
	case o.wake <- struct{}{}:
	default:
	}
}

// relayBatch envia os eventos mais antigos e apaga-os depois de confirmados pelo broker.
func (o *Outbox) relayBatch(ctx context.Context, send func(context.Context, []models.OutboxEvent) error) (int, error) {
	tx, err := o.db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	locked, err := models.TryLockOutbox(ctx, tx)
	if err != nil || !locked {
		return 0, err
	}
	events, err := models.NextOutboxEvents(ctx, tx, maxBatch)
	if err != nil || len(events) == 0 {
		return 0, err
	}
	if err := send(ctx, events); err != nil {
		return 0, err
	}
	ids := make([]int64, len(events))
	for i, event := range events {
		ids[i] = event.ID
	}
	if err := models.DeleteOutboxEvents(ctx, tx, ids); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	for _, event := range events {
		o.log.Info("evento publicado", "routingKey", event.RoutingKey)
	}
	return len(events), nil
}
