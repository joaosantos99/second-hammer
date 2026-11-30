package models

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type Bid struct {
	ID        int64     `json:"id"`
	AuctionID int64     `json:"auctionId"`
	BidderID  int64     `json:"bidderId"`
	Amount    float64   `json:"amount"`
	CreatedAt time.Time `json:"createdAt"`
}

func CreateBid(ctx context.Context, tx pgx.Tx, auctionID, bidderID int64, amount float64) (*Bid, error) {
	var b Bid
	err := tx.QueryRow(ctx, `
		INSERT INTO bids (auction_id, bidder_id, amount) VALUES ($1, $2, $3)
		RETURNING id, auction_id, bidder_id, amount, created_at`,
		auctionID, bidderID, amount).
		Scan(&b.ID, &b.AuctionID, &b.BidderID, &b.Amount, &b.CreatedAt)
	return &b, err
}

func ListBids(ctx context.Context, db DBTX, auctionID int64, limit, offset int) ([]Bid, error) {
	rows, err := db.Query(ctx, `
		SELECT id, auction_id, bidder_id, amount, created_at FROM bids
		WHERE auction_id = $1 ORDER BY amount DESC LIMIT $2 OFFSET $3`,
		auctionID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	bids := []Bid{}
	for rows.Next() {
		var b Bid
		if err := rows.Scan(&b.ID, &b.AuctionID, &b.BidderID, &b.Amount, &b.CreatedAt); err != nil {
			return nil, err
		}
		bids = append(bids, b)
	}
	return bids, rows.Err()
}

func HighestBid(ctx context.Context, db DBTX, auctionID int64) (*Bid, error) {
	var b Bid
	err := db.QueryRow(ctx, `
		SELECT id, auction_id, bidder_id, amount, created_at FROM bids
		WHERE auction_id = $1 ORDER BY amount DESC LIMIT 1`, auctionID).
		Scan(&b.ID, &b.AuctionID, &b.BidderID, &b.Amount, &b.CreatedAt)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	return &b, err
}
