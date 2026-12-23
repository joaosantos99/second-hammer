package models

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// DBTX é implementado tanto pelo pool como por uma transação, para que o mesmo
// código de acesso a dados possa correr dentro ou fora de uma transação.
type DBTX interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

const (
	StatusActive    = "active"
	StatusClosed    = "closed"
	StatusCancelled = "cancelled"
	StatusSettled   = "settled"
	StatusUnpaid    = "unpaid"
)

var Statuses = []string{StatusActive, StatusClosed, StatusCancelled, StatusSettled, StatusUnpaid}

type Auction struct {
	ID              int64      `json:"id"`
	ItemID          string     `json:"itemId"`
	SellerID        int64      `json:"sellerId"`
	Title           string     `json:"title"`
	StartingPrice   float64    `json:"startingPrice"`
	MinIncrement    float64    `json:"minIncrement"`
	CurrentPrice    float64    `json:"currentPrice"`
	HighestBidderID *int64     `json:"highestBidderId"`
	BidCount        int        `json:"bidCount"`
	Status          string     `json:"status"`
	EndsAt          time.Time  `json:"endsAt"`
	ClosedAt        *time.Time `json:"closedAt"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
}

type AuctionFilter struct {
	Status   string
	SellerID int64
	EndsFrom *time.Time
	EndsTo   *time.Time
	Limit    int
	Offset   int
}

var ErrNotFound = errors.New("not found")

const auctionColumns = `id, item_id, seller_id, title, starting_price, min_increment, current_price,
	highest_bidder_id, bid_count, status, ends_at, closed_at, created_at, updated_at`

func scanAuction(row pgx.Row) (*Auction, error) {
	var a Auction
	err := row.Scan(&a.ID, &a.ItemID, &a.SellerID, &a.Title, &a.StartingPrice, &a.MinIncrement,
		&a.CurrentPrice, &a.HighestBidderID, &a.BidCount, &a.Status, &a.EndsAt, &a.ClosedAt,
		&a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &a, err
}

func CreateAuction(ctx context.Context, db DBTX, a *Auction) (*Auction, error) {
	row := db.QueryRow(ctx, `
		INSERT INTO auctions (item_id, seller_id, title, starting_price, min_increment, current_price, ends_at)
		VALUES ($1, $2, $3, $4, $5, $4, $6)
		RETURNING `+auctionColumns,
		a.ItemID, a.SellerID, a.Title, a.StartingPrice, a.MinIncrement, a.EndsAt)
	return scanAuction(row)
}

func FindAuction(ctx context.Context, db DBTX, id int64) (*Auction, error) {
	return scanAuction(db.QueryRow(ctx, `SELECT `+auctionColumns+` FROM auctions WHERE id = $1`, id))
}

// FindAuctionForUpdate bloqueia a linha até ao fim da transação, serializando licitações concorrentes.
func FindAuctionForUpdate(ctx context.Context, tx pgx.Tx, id int64) (*Auction, error) {
	return scanAuction(tx.QueryRow(ctx, `SELECT `+auctionColumns+` FROM auctions WHERE id = $1 FOR UPDATE`, id))
}

func ListAuctions(ctx context.Context, db DBTX, f AuctionFilter) ([]Auction, error) {
	rows, err := db.Query(ctx, `
		SELECT `+auctionColumns+` FROM auctions
		WHERE ($1 = '' OR status = $1)
		  AND ($2::bigint = 0 OR seller_id = $2)
		  AND ($3::timestamptz IS NULL OR ends_at >= $3)
		  AND ($4::timestamptz IS NULL OR ends_at <= $4)
		ORDER BY ends_at ASC
		LIMIT $5 OFFSET $6`,
		f.Status, f.SellerID, f.EndsFrom, f.EndsTo, f.Limit, f.Offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	auctions := []Auction{}
	for rows.Next() {
		a, err := scanAuction(rows)
		if err != nil {
			return nil, err
		}
		auctions = append(auctions, *a)
	}
	return auctions, rows.Err()
}

func UpdateAuctionTerms(ctx context.Context, db DBTX, a *Auction) (*Auction, error) {
	row := db.QueryRow(ctx, `
		UPDATE auctions
		SET starting_price = $2, current_price = $2, min_increment = $3, ends_at = $4, updated_at = NOW()
		WHERE id = $1 AND status = 'active' AND bid_count = 0
		RETURNING `+auctionColumns,
		a.ID, a.StartingPrice, a.MinIncrement, a.EndsAt)
	return scanAuction(row)
}

func ApplyBid(ctx context.Context, tx pgx.Tx, id int64, bidderID int64, amount float64, endsAt time.Time) (*Auction, error) {
	row := tx.QueryRow(ctx, `
		UPDATE auctions
		SET current_price = $3, highest_bidder_id = $2, bid_count = bid_count + 1, ends_at = $4, updated_at = NOW()
		WHERE id = $1
		RETURNING `+auctionColumns,
		id, bidderID, amount, endsAt)
	return scanAuction(row)
}

// CancelAuction só cancela se o leilão continuar ativo e sem licitações.
func CancelAuction(ctx context.Context, db DBTX, id int64) (*Auction, error) {
	row := db.QueryRow(ctx, `
		UPDATE auctions SET status = 'cancelled', updated_at = NOW()
		WHERE id = $1 AND status = 'active' AND bid_count = 0
		RETURNING `+auctionColumns, id)
	return scanAuction(row)
}

// SetStatus muda o estado apenas se o estado atual for `from` (transição condicional).
func SetStatus(ctx context.Context, db DBTX, id int64, from, to string) (*Auction, error) {
	row := db.QueryRow(ctx, `
		UPDATE auctions SET status = $3, updated_at = NOW()
		WHERE id = $1 AND status = $2
		RETURNING `+auctionColumns,
		id, from, to)
	return scanAuction(row)
}

// CloseExpired fecha numa só instrução todos os leilões cujo prazo terminou.
// Como o UPDATE é condicional, cada leilão é fechado uma única vez mesmo com várias réplicas.
func CloseExpired(ctx context.Context, db DBTX) ([]Auction, error) {
	rows, err := db.Query(ctx, `
		UPDATE auctions SET status = 'closed', closed_at = NOW(), updated_at = NOW()
		WHERE status = 'active' AND ends_at <= NOW()
		RETURNING `+auctionColumns)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	closed := []Auction{}
	for rows.Next() {
		a, err := scanAuction(rows)
		if err != nil {
			return nil, err
		}
		closed = append(closed, *a)
	}
	return closed, rows.Err()
}

// IsUniqueViolation indica se o erro resulta de uma restrição UNIQUE.
func IsUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
