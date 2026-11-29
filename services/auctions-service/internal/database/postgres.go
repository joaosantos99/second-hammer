package database

import (
	"context"
	"embed"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Connect abre o pool de ligações e aplica o esquema, com novas tentativas
// enquanto o PostgreSQL ainda não estiver disponível.
func Connect(ctx context.Context, url string, log *slog.Logger) (*pgxpool.Pool, error) {
	schema, err := migrations.ReadFile("migrations/001_init.sql")
	if err != nil {
		return nil, err
	}

	var lastErr error
	for attempt := 1; attempt <= 10; attempt++ {
		pool, err := pgxpool.New(ctx, url)
		if err == nil {
			if _, err = pool.Exec(ctx, string(schema)); err == nil {
				log.Info("ligação ao PostgreSQL estabelecida")
				return pool, nil
			}
			pool.Close()
		}
		lastErr = err
		log.Warn("PostgreSQL indisponível, nova tentativa", "attempt", attempt, "err", err.Error())
		time.Sleep(3 * time.Second)
	}
	return nil, fmt.Errorf("não foi possível ligar ao PostgreSQL: %w", lastErr)
}
