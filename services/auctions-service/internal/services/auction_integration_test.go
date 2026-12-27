package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"secondhammer/auctions-service/internal/clients"
	"secondhammer/auctions-service/internal/models"
)

// withCatalog simula as respostas do catalog-service.
func withCatalog(t *testing.T, svc *AuctionService, status int, body string) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	t.Cleanup(srv.Close)
	svc.catalog = clients.NewCatalogClient(srv.URL, time.Second)
}

func newAuctionInput() CreateAuctionInput {
	return CreateAuctionInput{ItemID: "item-1", StartingPrice: 100, MinIncrement: 5, EndsAt: time.Now().Add(time.Hour)}
}

func TestCreate_ChecksItemInCatalog(t *testing.T) {
	const available = `{"id":"item-1","sellerId":1,"title":"Portátil","status":"available"}`
	tests := []struct {
		name          string
		catalogStatus int
		catalogBody   string
		status        int
	}{
		{"artigo próprio disponível", 200, available, 0},
		{"artigo de outro vendedor", 200, `{"id":"item-1","sellerId":9,"status":"available"}`, 403},
		{"artigo já vendido", 200, `{"id":"item-1","sellerId":1,"status":"sold"}`, 409},
		{"artigo inexistente", 404, `{}`, 400},
		{"catálogo com erro", 500, `{}`, 503},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, db := newTestService(t)
			withCatalog(t, svc, tt.catalogStatus, tt.catalogBody)

			_, err := svc.Create(context.Background(), seller, newAuctionInput(), "req-1")

			assertStatus(t, err, tt.status)
			want := 0
			if tt.status == 0 {
				want = 1
			}
			if got := len(outboxEvents(t, db, "auction.created")); got != want {
				t.Fatalf("%d eventos auction.created; want %d", got, want)
			}
		})
	}
}

func TestCreate_CatalogUnreachable(t *testing.T) {
	svc, _ := newTestService(t)
	svc.catalog = clients.NewCatalogClient("http://127.0.0.1:1", time.Second)
	_, err := svc.Create(context.Background(), seller, newAuctionInput(), "")
	assertStatus(t, err, 503)
}

func TestCreate_OneActiveAuctionPerItem(t *testing.T) {
	svc, _ := newTestService(t)
	withCatalog(t, svc, 200, `{"id":"item-1","sellerId":1,"title":"Portátil","status":"available"}`)

	accepted := 0
	for _, err := range concurrently(5, func(int) error {
		_, err := svc.Create(context.Background(), seller, newAuctionInput(), "")
		return err
	}) {
		if err == nil {
			accepted++
			continue
		}
		assertStatus(t, err, 409)
	}
	if accepted != 1 {
		t.Fatalf("%d leilões criados para o mesmo artigo; want 1", accepted)
	}
}

func TestUpdateAndCancel_OnlyOwnerAndWithoutBids(t *testing.T) {
	svc, db := newTestService(t)
	ctx := context.Background()
	auction := createAuction(t, db, time.Hour)
	price := 80.0

	_, err := svc.Update(ctx, auction.ID, ana, UpdateAuctionInput{StartingPrice: &price})
	assertStatus(t, err, 403)
	updated, err := svc.Update(ctx, auction.ID, seller, UpdateAuctionInput{StartingPrice: &price})
	if err != nil || updated.CurrentPrice != price {
		t.Fatalf("got %+v, %v; want preço %v", updated, err, price)
	}
	if events := outboxEvents(t, db, "auction.updated"); len(events) != 1 || events[0]["startingPrice"] != price {
		t.Fatalf("eventos auction.updated: %v", events)
	}

	if _, err := svc.PlaceBid(ctx, auction.ID, ana, PlaceBidInput{Amount: price}); err != nil {
		t.Fatal(err)
	}
	_, err = svc.Update(ctx, auction.ID, seller, UpdateAuctionInput{StartingPrice: &price})
	assertStatus(t, err, 409)
	assertStatus(t, svc.Cancel(ctx, auction.ID, seller), 409)
}

func TestCancel_TellsWatchers(t *testing.T) {
	svc, db := newTestService(t)
	ctx := context.Background()
	auction := createAuction(t, db, time.Hour)
	if err := svc.Watch(ctx, auction.ID, bruno); err != nil {
		t.Fatal(err)
	}
	if err := svc.Cancel(ctx, auction.ID, seller); err != nil {
		t.Fatal(err)
	}
	events := outboxEvents(t, db, "auction.cancelled")
	if len(events) != 1 || fmt.Sprint(events[0]["watcherIds"]) != fmt.Sprintf("[%d]", bruno) {
		t.Fatalf("eventos auction.cancelled: %v", events)
	}
}

func TestPaymentEvents_SettleOnlyClosedAuctions(t *testing.T) {
	svc, db := newTestService(t)
	ctx := context.Background()
	auction := createAuction(t, db, time.Hour)
	payload := json.RawMessage(fmt.Sprintf(`{"auctionId":"%d"}`, auction.ID))
	status := func() string {
		a, err := models.FindAuction(ctx, db, auction.ID)
		if err != nil {
			t.Fatal(err)
		}
		return a.Status
	}

	if err := svc.OnPaymentCompleted(ctx, payload); err != nil || status() != models.StatusActive {
		t.Fatalf("um leilão ativo não pode ser liquidado: %v, %s", err, status())
	}
	if _, err := models.SetStatus(ctx, db, auction.ID, models.StatusActive, models.StatusClosed); err != nil {
		t.Fatal(err)
	}
	if err := svc.OnPaymentCompleted(ctx, payload); err != nil || status() != models.StatusSettled {
		t.Fatalf("got %v, %s; want settled", err, status())
	}
	if err := svc.OnSaleFailed(ctx, payload); err != nil || status() != models.StatusSettled {
		t.Fatalf("um leilão pago não pode passar a não pago: %v, %s", err, status())
	}
}

// Cancel verifica primeiro se há licitações, mas uma pode chegar entre essa verificação e o
// UPDATE: a condição tem de estar também no UPDATE.
func TestCancelAuction_RefusesIfBidArrivedMeanwhile(t *testing.T) {
	svc, db := newTestService(t)
	ctx := context.Background()
	auction := createAuction(t, db, time.Hour)
	if _, err := svc.PlaceBid(ctx, auction.ID, ana, PlaceBidInput{Amount: 100}); err != nil {
		t.Fatal(err)
	}

	if _, err := models.CancelAuction(ctx, db, auction.ID); !errors.Is(err, models.ErrNotFound) {
		t.Fatalf("got %v; want ErrNotFound", err)
	}
	if _, err := models.UpdateAuctionTerms(ctx, db, auction); !errors.Is(err, models.ErrNotFound) {
		t.Fatalf("got %v; want ErrNotFound", err)
	}
}
