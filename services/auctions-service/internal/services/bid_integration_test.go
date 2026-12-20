package services

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"secondhammer/auctions-service/internal/database"
	"secondhammer/auctions-service/internal/messaging"
	"secondhammer/auctions-service/internal/models"
)

// Estes testes usam um PostgreSQL real, porque o que verificam são os bloqueios e as
// transações. Correr com `make test-integration`.
func newTestService(t *testing.T) (*AuctionService, *pgxpool.Pool) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL não definido; correr com make test-integration")
	}
	log := slog.New(slog.DiscardHandler)
	db, err := database.Connect(context.Background(), url, log)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(context.Background(), `TRUNCATE auctions, bids, watchers, outbox RESTART IDENTITY`); err != nil {
		t.Fatal(err)
	}
	return NewAuctionService(db, nil, messaging.NewOutbox(db, "test", log), 2*time.Minute, log), db
}

func createAuction(t *testing.T, db *pgxpool.Pool, endsIn time.Duration) *models.Auction {
	t.Helper()
	a, err := models.CreateAuction(context.Background(), db, &models.Auction{
		ItemID: "item-1", SellerID: seller, Title: "Portátil",
		StartingPrice: 100, MinIncrement: 5, EndsAt: time.Now().Add(endsIn),
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func outboxEvents(t *testing.T, db *pgxpool.Pool, routingKey string) []map[string]any {
	t.Helper()
	rows, err := db.Query(context.Background(), `SELECT message->'data' FROM outbox WHERE routing_key = $1 ORDER BY id`, routingKey)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
	if err != nil {
		t.Fatal(err)
	}
	events := make([]map[string]any, len(raw))
	for i := range raw {
		if err := json.Unmarshal(raw[i], &events[i]); err != nil {
			t.Fatal(err)
		}
	}
	return events
}

// concurrently corre fn n vezes ao mesmo tempo e devolve os erros.
func concurrently(n int, fn func(i int) error) []error {
	errs := make([]error, n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			errs[i] = fn(i)
		}()
	}
	close(start)
	wg.Wait()
	return errs
}

func TestPlaceBid_SimultaneousEqualBidsAcceptOnlyOne(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Hour)

	errs := concurrently(20, func(i int) error {
		_, err := svc.PlaceBid(context.Background(), auction.ID, int64(100+i), PlaceBidInput{Amount: 150})
		return err
	})

	accepted := 0
	for _, err := range errs {
		if err == nil {
			accepted++
			continue
		}
		assertStatus(t, err, 400)
	}
	if accepted != 1 {
		t.Fatalf("%d licitações aceites com o mesmo valor; want 1", accepted)
	}
	if events := outboxEvents(t, db, "bid.placed"); len(events) != 1 {
		t.Fatalf("%d eventos bid.placed; want 1", len(events))
	}
}

func TestPlaceBid_SimultaneousBidsKeepHighest(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Hour)

	const n = 20
	errs := concurrently(n, func(i int) error {
		_, err := svc.PlaceBid(context.Background(), auction.ID, int64(100+i), PlaceBidInput{Amount: float64(100 + 5*i)})
		return err
	})
	accepted := 0
	for _, err := range errs {
		if err == nil {
			accepted++
		}
	}

	got, err := svc.Get(context.Background(), auction.ID)
	if err != nil {
		t.Fatal(err)
	}
	// A mais alta é sempre válida, seja qual for a ordem de chegada.
	if want := float64(100 + 5*(n-1)); got.CurrentPrice != want || *got.HighestBidderID != 100+n-1 {
		t.Fatalf("preço %v do licitante %d; want %v do %d", got.CurrentPrice, *got.HighestBidderID, want, 100+n-1)
	}
	if got.BidCount != accepted {
		t.Fatalf("bidCount %d; want %d licitações aceites", got.BidCount, accepted)
	}
}

func TestPlaceBid_LastMinutesExtendAndNotifyPreviousBidder(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Minute)

	if _, err := svc.PlaceBid(context.Background(), auction.ID, ana, PlaceBidInput{Amount: 100}); err != nil {
		t.Fatal(err)
	}
	result, err := svc.PlaceBid(context.Background(), auction.ID, bruno, PlaceBidInput{Amount: 105})
	if err != nil {
		t.Fatal(err)
	}

	// Só a primeira prolonga: a segunda já encontra 3 minutos até ao fim.
	if want := auction.EndsAt.Add(2 * time.Minute); !result.Auction.EndsAt.Equal(want) || result.Extended {
		t.Fatalf("fim %v (extended=%v); want %v", result.Auction.EndsAt, result.Extended, want)
	}
	events := outboxEvents(t, db, "bid.placed")
	if len(events) != 2 || events[1]["previousBidderId"] != float64(ana) || events[1]["bidCount"] != float64(2) {
		t.Fatalf("eventos inesperados: %v", events)
	}
}

func TestPlaceBid_RejectedBidLeavesNoTrace(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Hour)

	_, err := svc.PlaceBid(context.Background(), auction.ID, ana, PlaceBidInput{Amount: 50})
	assertStatus(t, err, 400)

	bids, err := svc.ListBids(context.Background(), auction.ID, 10, 0)
	if err != nil {
		t.Fatal(err)
	}
	if events := outboxEvents(t, db, "bid.placed"); len(bids) != 0 || len(events) != 0 {
		t.Fatalf("%d licitações e %d eventos; want 0", len(bids), len(events))
	}
}

type failingOutbox struct{}

func (failingOutbox) Enqueue(context.Context, pgx.Tx, string, any) error {
	return errors.New("falha ao gravar o evento")
}
func (failingOutbox) Wake() {}

func TestPlaceBid_NotSavedIfEventCannotBeSaved(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Hour)
	svc.events = failingOutbox{}

	if _, err := svc.PlaceBid(context.Background(), auction.ID, ana, PlaceBidInput{Amount: 100}); err == nil {
		t.Fatal("a licitação foi aceite sem o evento")
	}
	got, err := svc.Get(context.Background(), auction.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.BidCount != 0 || got.HighestBid != nil {
		t.Fatalf("a licitação ficou gravada: %+v", got)
	}
}

func TestCloseExpired_ClosesOnceAcrossReplicas(t *testing.T) {
	svc, db := newTestService(t)
	auction := createAuction(t, db, time.Hour)
	if _, err := svc.PlaceBid(context.Background(), auction.ID, ana, PlaceBidInput{Amount: 120}); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(context.Background(), `UPDATE auctions SET ends_at = NOW() - INTERVAL '1 second'`); err != nil {
		t.Fatal(err)
	}

	for _, err := range concurrently(5, func(int) error {
		_, err := svc.CloseExpired(context.Background())
		return err
	}) {
		if err != nil {
			t.Fatal(err)
		}
	}

	events := outboxEvents(t, db, "auction.closed")
	if len(events) != 1 || events[0]["winnerId"] != float64(ana) || events[0]["finalPrice"] != float64(120) {
		t.Fatalf("eventos auction.closed: %v; want um, com vencedor %d e preço 120", events, ana)
	}
}
