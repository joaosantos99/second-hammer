package services

import (
	"fmt"
	"math"
	"time"

	"secondhammer/auctions-service/internal/httperr"
	"secondhammer/auctions-service/internal/models"
)

// roundCents evita que erros de vírgula flutuante (0.1 + 0.2 > 0.3) recusem valores exatos.
func roundCents(value float64) float64 {
	return math.Round(value*100) / 100
}

func minimumBid(a *models.Auction) float64 {
	if a.BidCount == 0 {
		return a.StartingPrice
	}
	return roundCents(a.CurrentPrice + a.MinIncrement)
}

// checkBid aplica as regras de licitação (RF10).
func checkBid(a *models.Auction, bidderID int64, amount float64, now time.Time) error {
	switch {
	case a.Status != models.StatusActive || !now.Before(a.EndsAt):
		return httperr.Conflict("o leilão não está ativo")
	case a.SellerID == bidderID:
		return httperr.Forbidden("o vendedor não pode licitar nos seus próprios leilões")
	case a.HighestBidderID != nil && *a.HighestBidderID == bidderID:
		return httperr.Conflict("já tem a licitação mais alta")
	}
	if minimum := minimumBid(a); amount < minimum {
		return httperr.BadRequest(fmt.Sprintf("a licitação mínima é %.2f", minimum))
	}
	return nil
}

// extendedEnd aplica o anti-sniping (RF12): uma licitação nos minutos finais prolonga o leilão.
func extendedEnd(endsAt, now time.Time, window time.Duration) (time.Time, bool) {
	if endsAt.Sub(now) <= window {
		return endsAt.Add(window), true
	}
	return endsAt, false
}
