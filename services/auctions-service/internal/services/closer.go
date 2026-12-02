package services

import (
	"context"
	"log/slog"
	"time"
)

// StartCloser verifica periodicamente se há leilões a encerrar. Corre em todas as
// réplicas sem coordenação, porque o fecho é feito com um UPDATE condicional.
func StartCloser(ctx context.Context, svc *AuctionService, interval time.Duration, log *slog.Logger) {
	ticker := time.NewTicker(interval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				count, err := svc.CloseExpired(ctx)
				if err != nil {
					log.Error("falha ao encerrar leilões", "err", err.Error())
					continue
				}
				if count > 0 {
					log.Info("leilões encerrados", "count", count)
				}
			}
		}
	}()
}
