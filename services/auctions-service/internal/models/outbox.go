package models

import (
	"context"

	"github.com/jackc/pgx/v5"
)

const relayLock = 1

type OutboxEvent struct {
	ID         int64
	RoutingKey string
	Message    []byte
}

func AddOutboxEvent(ctx context.Context, tx pgx.Tx, routingKey string, message []byte) error {
	_, err := tx.Exec(ctx, `INSERT INTO outbox (routing_key, message) VALUES ($1, $2::jsonb)`, routingKey, string(message))
	return err
}

// TryLockOutbox garante que só uma réplica envia de cada vez, para manter a ordem dos eventos.
func TryLockOutbox(ctx context.Context, tx pgx.Tx) (bool, error) {
	var locked bool
	err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock($1)`, relayLock).Scan(&locked)
	return locked, err
}

func NextOutboxEvents(ctx context.Context, tx pgx.Tx, limit int) ([]OutboxEvent, error) {
	rows, err := tx.Query(ctx, `SELECT id, routing_key, message::text FROM outbox ORDER BY id LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (OutboxEvent, error) {
		var e OutboxEvent
		var message string
		err := row.Scan(&e.ID, &e.RoutingKey, &message)
		e.Message = []byte(message)
		return e, err
	})
}

func DeleteOutboxEvents(ctx context.Context, tx pgx.Tx, ids []int64) error {
	_, err := tx.Exec(ctx, `DELETE FROM outbox WHERE id = ANY($1)`, ids)
	return err
}
