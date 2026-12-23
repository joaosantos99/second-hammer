package services

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/models"
)

type PlaceBidInput struct {
	Amount float64 `json:"amount" binding:"required,gte=0.01,lte=9999999999"`
}

type BidResult struct {
	Bid      *models.Bid     `json:"bid"`
	Auction  *models.Auction `json:"auction"`
	Extended bool            `json:"extended"`
}

// PlaceBid regista uma licitação (RF10, RF12). A linha do leilão é bloqueada com
// SELECT ... FOR UPDATE, pelo que licitações simultâneas são processadas em série
// e nunca são aceites duas licitações com o mesmo valor.
func (s *AuctionService) PlaceBid(ctx context.Context, auctionID, bidderID int64, in PlaceBidInput) (*BidResult, error) {
	amount := roundCents(in.Amount)

	tx, err := s.db.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	auction, err := models.FindAuctionForUpdate(ctx, tx, auctionID)
	if errors.Is(err, models.ErrNotFound) {
		return nil, httperr.NotFound("leilão não encontrado")
	}
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	if err := checkBid(auction, bidderID, amount, now); err != nil {
		return nil, err
	}
	endsAt, extended := extendedEnd(auction.EndsAt, now, s.antiSnipingWindow)

	previousBidder := auction.HighestBidderID

	bid, err := models.CreateBid(ctx, tx, auctionID, bidderID, amount)
	if models.IsUniqueViolation(err) {
		return nil, httperr.Conflict("já existe uma licitação com este valor")
	}
	if err != nil {
		return nil, err
	}
	updated, err := models.ApplyBid(ctx, tx, auctionID, bidderID, amount, endsAt)
	if err != nil {
		return nil, err
	}
	err = s.events.Enqueue(ctx, tx, "bid.placed", map[string]any{
		"auctionId":        updated.ID,
		"itemId":           updated.ItemID,
		"bidderId":         bidderID,
		"previousBidderId": previousBidder,
		"amount":           amount,
		"bidCount":         updated.BidCount,
		"endsAt":           updated.EndsAt,
	})
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.events.Wake()
	return &BidResult{Bid: bid, Auction: updated, Extended: extended}, nil
}

func (s *AuctionService) ListBids(ctx context.Context, auctionID int64, limit, offset int) ([]models.Bid, error) {
	if _, err := s.Get(ctx, auctionID); err != nil {
		return nil, err
	}
	return models.ListBids(ctx, s.db, auctionID, limit, offset)
}

func (s *AuctionService) Watch(ctx context.Context, auctionID, userID int64) error {
	if _, err := s.Get(ctx, auctionID); err != nil {
		return err
	}
	return models.AddWatcher(ctx, s.db, auctionID, userID)
}

func (s *AuctionService) Unwatch(ctx context.Context, auctionID, userID int64) error {
	return models.RemoveWatcher(ctx, s.db, auctionID, userID)
}

func decode(data json.RawMessage, v any) error {
	return json.Unmarshal(data, v)
}

func parseID(value string) (int64, error) {
	return strconv.ParseInt(value, 10, 64)
}
