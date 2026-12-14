package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"

	"secondhammer/auctions-service/internal/controllers"
	"secondhammer/auctions-service/internal/middleware"
)

// BrokerStatus indica se há ligação ao RabbitMQ.
type BrokerStatus interface {
	Connected() bool
}

func Register(r *gin.Engine, ac *controllers.AuctionController, broker BrokerStatus, jwtSecret string) {
	r.GET("/health", func(c *gin.Context) {
		// Apenas informativo: sem RabbitMQ o serviço continua a aceitar licitações.
		state := "disconnected"
		if broker.Connected() {
			state = "connected"
		}
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "auctions-service", "broker": state})
	})

	r.GET("/api/auctions/docs/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	auth := middleware.Authenticate(jwtSecret)
	auctions := r.Group("/api/auctions")
	{
		auctions.GET("", ac.List)
		auctions.POST("", auth, ac.Create)
		auctions.GET("/:id", ac.Get)
		auctions.PATCH("/:id", auth, ac.Update)
		auctions.DELETE("/:id", auth, ac.Cancel)

		auctions.GET("/:id/bids", ac.ListBids)
		auctions.POST("/:id/bids", auth, ac.PlaceBid)

		auctions.PUT("/:id/watch", auth, ac.Watch)
		auctions.DELETE("/:id/watch", auth, ac.Unwatch)
	}
}
