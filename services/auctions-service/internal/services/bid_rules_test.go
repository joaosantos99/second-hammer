package services

import (
	"errors"
	"net/http"
	"testing"
	"time"

	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/models"
)

const (
	seller = int64(1)
	ana    = int64(2)
	bruno  = int64(3)
)

var now = time.Date(2027, 1, 12, 10, 0, 0, 0, time.UTC)

func activeAuction() *models.Auction {
	return &models.Auction{
		SellerID: seller, Status: models.StatusActive,
		StartingPrice: 100, CurrentPrice: 100, MinIncrement: 5, EndsAt: now.Add(time.Hour),
	}
}

func withBid(a *models.Auction, bidder int64, amount float64) *models.Auction {
	a.HighestBidderID, a.CurrentPrice, a.BidCount = &bidder, amount, a.BidCount+1
	return a
}

func TestCheckBid(t *testing.T) {
	ended := activeAuction()
	ended.EndsAt = now
	cancelled := activeAuction()
	cancelled.Status = models.StatusCancelled
	cents := withBid(activeAuction(), ana, 0.1)
	cents.MinIncrement = 0.2

	tests := []struct {
		name    string
		auction *models.Auction
		bidder  int64
		amount  float64
		status  int // 0 = aceite
	}{
		{"primeira licitação igual ao preço base", activeAuction(), ana, 100, 0},
		{"primeira licitação abaixo do preço base", activeAuction(), ana, 99.99, http.StatusBadRequest},
		{"igual ao preço atual mais o incremento", withBid(activeAuction(), ana, 100), bruno, 105, 0},
		{"abaixo do incremento mínimo", withBid(activeAuction(), ana, 100), bruno, 104.99, http.StatusBadRequest},
		{"mínimo exato com cêntimos", cents, bruno, 0.3, 0},
		{"vendedor no próprio leilão", activeAuction(), seller, 200, http.StatusForbidden},
		{"quem já tem a licitação mais alta", withBid(activeAuction(), ana, 100), ana, 200, http.StatusConflict},
		{"no instante exato do fim", ended, ana, 200, http.StatusConflict},
		{"leilão cancelado", cancelled, ana, 200, http.StatusConflict},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertStatus(t, checkBid(tt.auction, tt.bidder, tt.amount, now), tt.status)
		})
	}
}

func TestExtendedEnd(t *testing.T) {
	const window = 2 * time.Minute
	tests := []struct {
		name      string
		remaining time.Duration
		extended  bool
	}{
		{"longe do fim", time.Hour, false},
		{"um segundo antes da janela", window + time.Second, false},
		{"no limite da janela", window, true},
		{"no último segundo", time.Second, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			endsAt := now.Add(tt.remaining)
			want := endsAt
			if tt.extended {
				want = endsAt.Add(window)
			}
			got, extended := extendedEnd(endsAt, now, window)
			if extended != tt.extended || !got.Equal(want) {
				t.Fatalf("got %v, %v; want %v, %v", got, extended, want, tt.extended)
			}
		})
	}
}

func assertStatus(t *testing.T, err error, want int) {
	t.Helper()
	if want == 0 {
		if err != nil {
			t.Fatalf("licitação recusada: %v", err)
		}
		return
	}
	var httpErr *httperr.Error
	if !errors.As(err, &httpErr) {
		t.Fatalf("got %v; want um erro HTTP %d", err, want)
	}
	if httpErr.Status != want {
		t.Fatalf("got %d (%v); want %d", httpErr.Status, err, want)
	}
}
