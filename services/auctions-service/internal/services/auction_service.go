package services

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"secondhammer/auctions-service/internal/clients"
	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/models"
)

// Outbox grava um evento na transação em curso; Wake pede o envio depois do commit.
type Outbox interface {
	Enqueue(ctx context.Context, tx pgx.Tx, routingKey string, payload any) error
	Wake()
}

type AuctionService struct {
	db                *pgxpool.Pool
	catalog           *clients.CatalogClient
	events            Outbox
	antiSnipingWindow time.Duration
	log               *slog.Logger
}

func NewAuctionService(db *pgxpool.Pool, catalog *clients.CatalogClient, events Outbox, antiSniping time.Duration, log *slog.Logger) *AuctionService {
	return &AuctionService{db: db, catalog: catalog, events: events, antiSnipingWindow: antiSniping, log: log}
}

// inTx grava os dados e os respetivos eventos na mesma transação.
func (s *AuctionService) inTx(ctx context.Context, work func(tx pgx.Tx) error) error {
	if err := pgx.BeginFunc(ctx, s.db, work); err != nil {
		return err
	}
	s.events.Wake()
	return nil
}

// Os valores são guardados em NUMERIC(12,2): entre um cêntimo e 10 mil milhões.
type CreateAuctionInput struct {
	ItemID        string    `json:"itemId" binding:"required"`
	StartingPrice float64   `json:"startingPrice" binding:"required,gte=0.01,lte=9999999999"`
	MinIncrement  float64   `json:"minIncrement" binding:"required,gte=0.01,lte=9999999999"`
	EndsAt        time.Time `json:"endsAt" binding:"required"`
}

type UpdateAuctionInput struct {
	StartingPrice *float64   `json:"startingPrice" binding:"omitempty,gte=0.01,lte=9999999999"`
	MinIncrement  *float64   `json:"minIncrement" binding:"omitempty,gte=0.01,lte=9999999999"`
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

	var auction *models.Auction
	err = s.inTx(ctx, func(tx pgx.Tx) error {
		var err error
		auction, err = models.CreateAuction(ctx, tx, &models.Auction{
			ItemID:        item.ID,
			SellerID:      sellerID,
			Title:         item.Title,
			StartingPrice: in.StartingPrice,
			MinIncrement:  in.MinIncrement,
			EndsAt:        in.EndsAt.UTC(),
		})
		if err != nil {
			return err
		}
		return s.events.Enqueue(ctx, tx, "auction.created", termsEvent(auction))
	})
	if models.IsUniqueViolation(err) {
		return nil, httperr.Conflict("o artigo já está noutro leilão ativo")
	}
	if err != nil {
		return nil, err
	}
	return auction, nil
}

func termsEvent(a *models.Auction) map[string]any {
	return map[string]any{
		"auctionId":     a.ID,
		"itemId":        a.ItemID,
		"sellerId":      a.SellerID,
		"startingPrice": a.StartingPrice,
		"endsAt":        a.EndsAt,
	}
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

	var updated *models.Auction
	err = s.inTx(ctx, func(tx pgx.Tx) error {
		var err error
		if updated, err = models.UpdateAuctionTerms(ctx, tx, auction); err != nil {
			return err
		}
		return s.events.Enqueue(ctx, tx, "auction.updated", termsEvent(updated))
	})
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
	err := s.inTx(ctx, func(tx pgx.Tx) error {
		auction, err := models.CancelAuction(ctx, tx, id)
		if err != nil {
			return err
		}
		watchers, err := models.WatcherIDs(ctx, tx, id)
		if err != nil {
			return err
		}
		return s.events.Enqueue(ctx, tx, "auction.cancelled", map[string]any{
			"auctionId":  auction.ID,
			"itemId":     auction.ItemID,
			"sellerId":   auction.SellerID,
			"watcherIds": watchers,
		})
	})
	if errors.Is(err, models.ErrNotFound) {
		// Entretanto recebeu uma licitação ou foi fechado.
		return httperr.Conflict("só é possível cancelar leilões ativos sem licitações")
	}
	return err
}

// CloseExpired é chamado periodicamente para encerrar os leilões cujo prazo terminou (RF13).
func (s *AuctionService) CloseExpired(ctx context.Context) (int, error) {
	count := 0
	err := s.inTx(ctx, func(tx pgx.Tx) error {
		closed, err := models.CloseExpired(ctx, tx)
		if err != nil {
			return err
		}
		for _, a := range closed {
			watchers, err := models.WatcherIDs(ctx, tx, a.ID)
			if err != nil {
				return err
			}
			err = s.events.Enqueue(ctx, tx, "auction.closed", map[string]any{
				"auctionId":  a.ID,
				"itemId":     a.ItemID,
				"sellerId":   a.SellerID,
				"winnerId":   a.HighestBidderID,
				"finalPrice": a.CurrentPrice,
				"watcherIds": watchers,
			})
			if err != nil {
				return err
			}
		}
		count = len(closed)
		return nil
	})
	return count, err
}

// Handlers dos eventos publicados pelo payments-service.

func (s *AuctionService) OnPaymentCompleted(ctx context.Context, data json.RawMessage) error {
	return s.settle(ctx, data, models.StatusSettled)
}

// OnSaleFailed trata as encomendas que expiraram ou foram anuladas.
func (s *AuctionService) OnSaleFailed(ctx context.Context, data json.RawMessage) error {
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
