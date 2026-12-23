package controllers

import (
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/middleware"
	"secondhammer/auctions-service/internal/models"
	"secondhammer/auctions-service/internal/services"
)

type AuctionController struct {
	svc *services.AuctionService
	log *slog.Logger
}

func NewAuctionController(svc *services.AuctionService, log *slog.Logger) *AuctionController {
	return &AuctionController{svc: svc, log: log}
}

// Create godoc
// @Summary      Criar um leilão para um artigo próprio
// @Tags         Auctions
// @Security     BearerAuth
// @Accept       json
// @Produce      json
// @Param        body  body      services.CreateAuctionInput  true  "Dados do leilão"
// @Success      201   {object}  models.Auction
// @Failure      400   {object}  httperr.Error
// @Failure      401   {object}  httperr.Error
// @Failure      403   {object}  httperr.Error
// @Failure      409   {object}  httperr.Error
// @Failure      503   {object}  httperr.Error
// @Router       /api/auctions [post]
func (ac *AuctionController) Create(c *gin.Context) {
	var in services.CreateAuctionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		ac.fail(c, httperr.BadRequest("dados do leilão inválidos: "+err.Error()))
		return
	}
	auction, err := ac.svc.Create(c.Request.Context(), c.GetInt64(middleware.CtxUserID), in, c.GetString(middleware.CtxRequestID))
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.Header("Location", "/api/auctions/"+strconv.FormatInt(auction.ID, 10))
	c.JSON(http.StatusCreated, auction)
}

// List godoc
// @Summary      Listar leilões, com filtros por estado e data
// @Tags         Auctions
// @Produce      json
// @Param        status    query  string  false  "active | closed | cancelled | settled | unpaid"
// @Param        sellerId  query  int     false  "id do vendedor"
// @Param        endsFrom  query  string  false  "data mínima de fim (RFC3339)"
// @Param        endsTo    query  string  false  "data máxima de fim (RFC3339)"
// @Param        page      query  int     false  "página"  default(1)
// @Param        limit     query  int     false  "resultados por página"  default(20)
// @Success      200  {array}   models.Auction
// @Failure      400  {object}  httperr.Error
// @Router       /api/auctions [get]
func (ac *AuctionController) List(c *gin.Context) {
	if status := c.Query("status"); status != "" && !slices.Contains(models.Statuses, status) {
		ac.fail(c, httperr.BadRequest("status deve ser um de: "+strings.Join(models.Statuses, ", ")))
		return
	}
	page, limit := pagination(c)
	filter := models.AuctionFilter{
		Status: c.Query("status"),
		Limit:  limit,
		Offset: (page - 1) * limit,
	}
	if v := c.Query("sellerId"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			ac.fail(c, httperr.BadRequest("sellerId inválido"))
			return
		}
		filter.SellerID = id
	}
	for key, target := range map[string]**time.Time{"endsFrom": &filter.EndsFrom, "endsTo": &filter.EndsTo} {
		if v := c.Query(key); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				ac.fail(c, httperr.BadRequest(key+" deve estar no formato RFC3339"))
				return
			}
			*target = &t
		}
	}

	auctions, err := ac.svc.List(c.Request.Context(), filter)
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, auctions)
}

// Get godoc
// @Summary      Consultar um leilão e a licitação mais alta
// @Tags         Auctions
// @Produce      json
// @Param        id   path      int  true  "id do leilão"
// @Success      200  {object}  services.AuctionDetail
// @Failure      404  {object}  httperr.Error
// @Router       /api/auctions/{id} [get]
func (ac *AuctionController) Get(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	auction, err := ac.svc.Get(c.Request.Context(), id)
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, auction)
}

// Update godoc
// @Summary      Alterar um leilão ainda sem licitações
// @Tags         Auctions
// @Security     BearerAuth
// @Accept       json
// @Produce      json
// @Param        id    path      int                          true  "id do leilão"
// @Param        body  body      services.UpdateAuctionInput  true  "Campos a alterar"
// @Success      200   {object}  models.Auction
// @Failure      400   {object}  httperr.Error
// @Failure      403   {object}  httperr.Error
// @Failure      404   {object}  httperr.Error
// @Failure      409   {object}  httperr.Error
// @Router       /api/auctions/{id} [patch]
func (ac *AuctionController) Update(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	var in services.UpdateAuctionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		ac.fail(c, httperr.BadRequest("dados inválidos: "+err.Error()))
		return
	}
	auction, err := ac.svc.Update(c.Request.Context(), id, c.GetInt64(middleware.CtxUserID), in)
	if err != nil {
		ac.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, auction)
}

// Cancel godoc
// @Summary      Cancelar um leilão ainda sem licitações
// @Tags         Auctions
// @Security     BearerAuth
// @Param        id   path  int  true  "id do leilão"
// @Success      204
// @Failure      403  {object}  httperr.Error
// @Failure      404  {object}  httperr.Error
// @Failure      409  {object}  httperr.Error
// @Router       /api/auctions/{id} [delete]
func (ac *AuctionController) Cancel(c *gin.Context) {
	id, ok := ac.pathID(c)
	if !ok {
		return
	}
	if err := ac.svc.Cancel(c.Request.Context(), id, c.GetInt64(middleware.CtxUserID)); err != nil {
		ac.fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (ac *AuctionController) pathID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		ac.fail(c, httperr.BadRequest("id inválido"))
		return 0, false
	}
	return id, true
}

func (ac *AuctionController) fail(c *gin.Context, err error) {
	status, message := httperr.StatusOf(err)
	if status >= 500 {
		ac.log.Error("erro interno", "reqId", c.GetString(middleware.CtxRequestID), "err", err.Error())
	}
	c.AbortWithStatusJSON(status, gin.H{"error": message})
}

func pagination(c *gin.Context) (int, int) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	return page, limit
}
