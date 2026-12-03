// @title                       SecondHammer - Auctions Service
// @version                     0.1.0
// @description                 Ciclo de vida dos leilões, licitações, prolongamento anti-sniping, fecho automático e leilões seguidos.
// @host                        localhost:8080
// @BasePath                    /
// @securityDefinitions.apikey  BearerAuth
// @in                          header
// @name                        Authorization
// @description                 Token JWT no formato "Bearer <token>"
package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"secondhammer/auctions-service/internal/clients"
	"secondhammer/auctions-service/internal/config"
	"secondhammer/auctions-service/internal/controllers"
	"secondhammer/auctions-service/internal/database"
	"secondhammer/auctions-service/internal/logger"
	"secondhammer/auctions-service/internal/messaging"
	"secondhammer/auctions-service/internal/middleware"
	"secondhammer/auctions-service/internal/routes"
	"secondhammer/auctions-service/internal/services"

	_ "secondhammer/auctions-service/docs"
)

func main() {
	cfg := config.Load()
	log := logger.New(cfg.ServiceName, cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	db, err := database.Connect(ctx, cfg.DatabaseURL, log)
	if err != nil {
		log.Error("falha ao arrancar", "err", err.Error())
		os.Exit(1)
	}
	defer db.Close()

	broker, err := messaging.Connect(cfg.RabbitMQURL, cfg.EventsExchange, cfg.ServiceName, log)
	if err != nil {
		log.Error("falha ao arrancar", "err", err.Error())
		os.Exit(1)
	}
	defer broker.Close()

	catalog := clients.NewCatalogClient(cfg.CatalogServiceURL, cfg.CatalogTimeout)
	auctionService := services.NewAuctionService(db, catalog, broker, cfg.AntiSnipingWindow, log)

	err = broker.Consume(cfg.QueueName, map[string]messaging.Handler{
		"payment.completed": auctionService.OnPaymentCompleted,
		"order.expired":     auctionService.OnOrderExpired,
	})
	if err != nil {
		log.Error("falha ao consumir eventos", "err", err.Error())
		os.Exit(1)
	}

	services.StartCloser(ctx, auctionService, cfg.CloseInterval, log)

	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery(), middleware.RequestLogger(log))
	routes.Register(r, controllers.NewAuctionController(auctionService, log), cfg.JWTSecret)

	srv := &http.Server{Addr: ":" + cfg.Port, Handler: r, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		log.Info("auctions-service a escutar", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("erro no servidor HTTP", "err", err.Error())
			stop()
		}
	}()

	<-ctx.Done()
	log.Info("a terminar auctions-service")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
