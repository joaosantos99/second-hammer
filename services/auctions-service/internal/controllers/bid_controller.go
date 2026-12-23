package controllers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/middleware"
	"secondhammer/auctions-service/internal/services"
)

// PlaceBid godoc
// @Summary      Licitar num leilão ativo
// @Description  O valor tem de ser igual ou superior ao preço atual mais o incremento mínimo.
// @Description  Uma licitação nos dois minutos finais prolonga o leilão por mais dois minutos.
// @Tags         Bids
// @Security     BearerAuth
// @Accept       json
// @Produce      json
// @Param        id    path      int                     true  "id do leilão"
// @Param        body  body      services.PlaceBidInput  true  "Valor da licitação"
// @Success      201   {object}  services.BidResult
// @Failure      400   {object}  httperr.Error
// @Failure      403   {object}  httperr.Error
// @Failure      404   {object}  httperr.Error
// @Failure      409   {object}  httperr.Error
// @Router       /api/auctions/{id}/bids [post]
func (ac *AuctionController) PlaceBid(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	var in services.PlaceBidInput
	if err := c.ShouldBindJSON(&in); err != nil {
		ac.fail(c, httperr.BadRequest("amount é obrigatório e deve estar entre 0.01 e 9999999999"))
		return
	}
	result, err := ac.svc.PlaceBid(c.Request.Context(), id, c.GetInt64(middleware.CtxUserID), in)
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, result)
}

// ListBids godoc
// @Summary      Consultar o histórico de licitações
// @Tags         Bids
// @Produce      json
// @Param        id     path   int  true   "id do leilão"
// @Param        page   query  int  false  "página"  default(1)
// @Param        limit  query  int  false  "resultados por página"  default(20)
// @Success      200    {array}   models.Bid
// @Failure      404    {object}  httperr.Error
// @Router       /api/auctions/{id}/bids [get]
func (ac *AuctionController) ListBids(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	page, limit := pagination(c)
	bids, err := ac.svc.ListBids(c.Request.Context(), id, limit, (page-1)*limit)
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, bids)
}

// Watch godoc
// @Summary      Seguir um leilão
// @Tags         Watchlist
// @Security     BearerAuth
// @Param        id   path  int  true  "id do leilão"
// @Success      204
// @Failure      404  {object}  httperr.Error
// @Router       /api/auctions/{id}/watch [put]
func (ac *AuctionController) Watch(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	if err := ac.svc.Watch(c.Request.Context(), id, c.GetInt64(middleware.CtxUserID)); err != nil {
		ac.fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// Unwatch godoc
// @Summary      Deixar de seguir um leilão
// @Tags         Watchlist
// @Security     BearerAuth
// @Param        id   path  int  true  "id do leilão"
// @Success      204
// @Router       /api/auctions/{id}/watch [delete]
func (ac *AuctionController) Unwatch(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	if err := ac.svc.Unwatch(c.Request.Context(), id, c.GetInt64(middleware.CtxUserID)); err != nil {
		ac.fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
