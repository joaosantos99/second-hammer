package routes

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"

	"secondhammer/auctions-service/internal/controllers"
	"secondhammer/auctions-service/internal/services"
)

const secret = "test-secret"

type fakeBroker bool

func (b fakeBroker) Connected() bool { return bool(b) }

// Sem base de dados: estes testes só cobrem pedidos recusados antes de lá chegar.
func request(t *testing.T, method, path, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	log := slog.New(slog.DiscardHandler)
	r := gin.New()
	svc := services.NewAuctionService(nil, nil, nil, time.Minute, log)
	Register(r, controllers.NewAuctionController(svc, log), fakeBroker(false), secret)

	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res := httptest.NewRecorder()
	r.ServeHTTP(res, req)
	return res
}

func sign(t *testing.T, method jwt.SigningMethod, key any, expires time.Duration) string {
	t.Helper()
	token, err := jwt.NewWithClaims(method, jwt.MapClaims{
		"sub": "2", "role": "user", "exp": time.Now().Add(expires).Unix(),
	}).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func TestAuthentication(t *testing.T) {
	tests := map[string]string{
		"sem token":                "",
		"token inválido":           "abc",
		"assinado com outra chave": sign(t, jwt.SigningMethodHS256, []byte("outra"), time.Hour),
		"expirado":                 sign(t, jwt.SigningMethodHS256, []byte(secret), -time.Minute),
		"sem assinatura (none)":    sign(t, jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, time.Hour),
	}
	for name, token := range tests {
		t.Run(name, func(t *testing.T) {
			if res := request(t, http.MethodPost, "/api/auctions/1/bids", token, `{"amount":10}`); res.Code != http.StatusUnauthorized {
				t.Fatalf("got %d; want 401", res.Code)
			}
		})
	}
}

func TestInvalidRequests(t *testing.T) {
	token := sign(t, jwt.SigningMethodHS256, []byte(secret), time.Hour)
	tests := []struct{ name, method, path, body string }{
		{"licitação sem valor", http.MethodPost, "/api/auctions/1/bids", `{}`},
		{"licitação negativa", http.MethodPost, "/api/auctions/1/bids", `{"amount":-1}`},
		{"licitação abaixo de um cêntimo", http.MethodPost, "/api/auctions/1/bids", `{"amount":0.001}`},
		{"licitação que não cabe na base de dados", http.MethodPost, "/api/auctions/1/bids", `{"amount":1e15}`},
		{"JSON inválido", http.MethodPost, "/api/auctions/1/bids", `{`},
		{"id inválido", http.MethodPost, "/api/auctions/abc/bids", `{"amount":10}`},
		{"leilão sem artigo", http.MethodPost, "/api/auctions", `{"startingPrice":1,"minIncrement":1,"endsAt":"2030-01-01T00:00:00Z"}`},
		{"leilão que já terminou", http.MethodPost, "/api/auctions", `{"itemId":"a","startingPrice":1,"minIncrement":1,"endsAt":"2020-01-01T00:00:00Z"}`},
		{"estado desconhecido", http.MethodGet, "/api/auctions?status=zzz", ""},
		{"data inválida", http.MethodGet, "/api/auctions?endsFrom=ontem", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if res := request(t, tt.method, tt.path, token, tt.body); res.Code != http.StatusBadRequest {
				t.Fatalf("got %d (%s); want 400", res.Code, res.Body)
			}
		})
	}
}

func TestHealthStaysUpWithoutBroker(t *testing.T) {
	res := request(t, http.MethodGet, "/health", "", "")
	if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), `"broker":"disconnected"`) {
		t.Fatalf("got %d %s", res.Code, res.Body)
	}
}
