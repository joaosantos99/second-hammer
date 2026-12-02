package services

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"secondhammer/auctions-service/internal/clients"
	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/models"
)

type Publisher interface {
	Publish(ctx context.Context, routingKey string, payload any)
}

type AuctionService struct {
	db                *pgxpool.Pool
	catalog           *clients.CatalogClient
	events            Publisher
	antiSnipingWindow time.Duration
	log               *slog.Logger
}

func NewAuctionService(db *pgxpool.Pool, catalog *clients.CatalogClient, events Publisher, antiSniping time.Duration, log *slog.Logger) *AuctionService {
	return &AuctionService{db: db, catalog: catalog, events: events, antiSnipingWindow: antiSniping, log: log}
}

type CreateAuctionInput struct {
	ItemID        string    `json:"itemId" binding:"required"`
	StartingPrice float64   `json:"startingPrice" binding:"required,gt=0"`
	MinIncrement  float64   `json:"minIncrement" binding:"required,gt=0"`
	EndsAt        time.Time `json:"endsAt" binding:"required"`
}

type UpdateAuctionInput struct {
	StartingPrice *float64   `json:"startingPrice" binding:"omitempty,gt=0"`
	MinIncrement  *float64   `json:"minIncrement" binding:"omitempty,gt=0"`
	EndsAt        *time.Time `json:"endsAt"`
}

type AuctionDetail struct {
	models.Auction
	HighestBid *models.Bid `json:"highestBid"`
}

func (s *AuctionService) Create(ctx context.Context, sellerID int64, in CreateAuctionInput, requestID string) (*models.Auction, error) {
	if in.EndsAt.Before(time.Now().Add(5 * time.Minute)) {
		return nil, httperr.BadRequest("endsAt deve ser pelo menos 5 minutos no futuro")
	}

	item, err := s.catalog.GetItem(ctx, in.ItemID, requestID)
	if err != nil {
		return nil, err
	}
	if item.SellerID != sellerID {
		return nil, httperr.Forbidden("o artigo pertence a outro utilizador")
	}
	if item.Status != "available" {
		return nil, httperr.Conflict("o artigo não está disponível para leilão")
	}

	auction, err := models.CreateAuction(ctx, s.db, &models.Auction{
		ItemID:        item.ID,
		SellerID:      sellerID,
		Title:         item.Title,
		StartingPrice: in.StartingPrice,
		MinIncrement:  in.MinIncrement,
		EndsAt:        in.EndsAt.UTC(),
	})
	if models.IsUniqueViolation(err) {
		return nil, httperr.Conflict("o artigo já está noutro leilão ativo")
	}
	if err != nil {
		return nil, err
	}

	s.events.Publish(ctx, "auction.created", map[string]any{
		"auctionId":     auction.ID,
		"itemId":        auction.ItemID,
		"sellerId":      auction.SellerID,
		"startingPrice": auction.StartingPrice,
		"endsAt":        auction.EndsAt,
	})
	return auction, nil
}

func (s *AuctionService) List(ctx context.Context, f models.AuctionFilter) ([]models.Auction, error) {
	return models.ListAuctions(ctx, s.db, f)
}

func (s *AuctionService) Get(ctx context.Context, id int64) (*AuctionDetail, error) {
	auction, err := models.FindAuction(ctx, s.db, id)
	if errors.Is(err, models.ErrNotFound) {
		return nil, httperr.NotFound("leilão não encontrado")
	}
	if err != nil {
		return nil, err
	}
	highest, err := models.HighestBid(ctx, s.db, id)
	if err != nil {
		return nil, err
	}
	return &AuctionDetail{Auction: *auction, HighestBid: highest}, nil
}

func (s *AuctionService) ownedEditable(ctx context.Context, id, userID int64) (*models.Auction, error) {
	auction, err := models.FindAuction(ctx, s.db, id)
	if errors.Is(err, models.ErrNotFound) {
		return nil, httperr.NotFound("leilão não encontrado")
	}
	if err != nil {
		return nil, err
	}
	if auction.SellerID != userID {
		return nil, httperr.Forbidden("o leilão pertence a outro utilizador")
	}
	if auction.Status != models.StatusActive || auction.BidCount > 0 {
		return nil, httperr.Conflict("só é possível alterar leilões ativos sem licitações")
	}
	return auction, nil
}

func (s *AuctionService) Update(ctx context.Context, id, userID int64, in UpdateAuctionInput) (*models.Auction, error) {
	auction, err := s.ownedEditable(ctx, id, userID)
	if err != nil {
		return nil, err
	}
	if in.StartingPrice != nil {
		auction.StartingPrice = *in.StartingPrice
	}
	if in.MinIncrement != nil {
		auction.MinIncrement = *in.MinIncrement
	}
	if in.EndsAt != nil {
		if in.EndsAt.Before(time.Now().Add(5 * time.Minute)) {
			return nil, httperr.BadRequest("endsAt deve ser pelo menos 5 minutos no futuro")
		}
		auction.EndsAt = in.EndsAt.UTC()
	}

	updated, err := models.UpdateAuctionTerms(ctx, s.db, auction)
	if errors.Is(err, models.ErrNotFound) {
		// Entretanto recebeu uma licitação ou foi fechado.
		return nil, httperr.Conflict("só é possível alterar leilões ativos sem licitações")
	}
	return updated, err
}

func (s *AuctionService) Cancel(ctx context.Context, id, userID int64) error {
	if _, err := s.ownedEditable(ctx, id, userID); err != nil {
		return err
	}
	auction, err := models.SetStatus(ctx, s.db, id, models.StatusActive, models.StatusCancelled)
	if errors.Is(err, models.ErrNotFound) {
		return httperr.Conflict("o leilão já não está ativo")
	}
	if err != nil {
		return err
	}

	watchers, err := models.WatcherIDs(ctx, s.db, id)
	if err != nil {
		s.log.Warn("não foi possível obter seguidores", "auctionId", id, "err", err.Error())
	}
	s.events.Publish(ctx, "auction.cancelled", map[string]any{
		"auctionId":  auction.ID,
		"itemId":     auction.ItemID,
		"sellerId":   auction.SellerID,
		"watcherIds": watchers,
	})
	return nil
}

// CloseExpired é chamado periodicamente para encerrar os leilões cujo prazo terminou (RF13).
func (s *AuctionService) CloseExpired(ctx context.Context) (int, error) {
	closed, err := models.CloseExpired(ctx, s.db)
	if err != nil {
		return 0, err
	}
	for _, a := range closed {
		watchers, err := models.WatcherIDs(ctx, s.db, a.ID)
		if err != nil {
			s.log.Warn("não foi possível obter seguidores", "auctionId", a.ID, "err", err.Error())
		}
		s.events.Publish(ctx, "auction.closed", map[string]any{
			"auctionId":  a.ID,
			"itemId":     a.ItemID,
			"sellerId":   a.SellerID,
			"winnerId":   a.HighestBidderID,
			"finalPrice": a.CurrentPrice,
			"watcherIds": watchers,
		})
	}
	return len(closed), nil
}

// Handlers dos eventos publicados pelo payments-service.

func (s *AuctionService) OnPaymentCompleted(ctx context.Context, data json.RawMessage) error {
	return s.settle(ctx, data, models.StatusSettled)
}

func (s *AuctionService) OnOrderExpired(ctx context.Context, data json.RawMessage) error {
	return s.settle(ctx, data, models.StatusUnpaid)
}

func (s *AuctionService) settle(ctx context.Context, data json.RawMessage, status string) error {
	var payload struct {
		AuctionID string `json:"auctionId"`
	}
	if err := decode(data, &payload); err != nil {
		return err
	}
	id, err := parseID(payload.AuctionID)
	if err != nil {
		return err
	}
	_, err = models.SetStatus(ctx, s.db, id, models.StatusClosed, status)
	if errors.Is(err, models.ErrNotFound) {
		s.log.Warn("leilão não estava fechado ao receber evento de pagamento", "auctionId", id, "status", status)
		return nil
	}
	return err
}
