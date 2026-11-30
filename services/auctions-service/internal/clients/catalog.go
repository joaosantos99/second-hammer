package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"secondhammer/auctions-service/internal/httperr"
)

// CatalogClient faz a única chamada síncrona entre serviços: confirmar o artigo
// antes de criar um leilão. Tem um tempo limite curto para não bloquear o serviço.
type CatalogClient struct {
	baseURL string
	http    *http.Client
}

type Item struct {
	ID       string `json:"id"`
	SellerID int64  `json:"sellerId"`
	Title    string `json:"title"`
	Status   string `json:"status"`
}

func NewCatalogClient(baseURL string, timeout time.Duration) *CatalogClient {
	return &CatalogClient{baseURL: baseURL, http: &http.Client{Timeout: timeout}}
}

func (c *CatalogClient) GetItem(ctx context.Context, itemID, requestID string) (*Item, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/api/items/"+url.PathEscape(itemID), nil)
	if err != nil {
		return nil, err
	}
	if requestID != "" {
		req.Header.Set("X-Request-Id", requestID)
	}

	res, err := c.http.Do(req)
	if err != nil {
		return nil, httperr.Unavailable("serviço de catálogo indisponível, tente novamente")
	}
	defer res.Body.Close()

	switch {
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusBadRequest:
		return nil, httperr.BadRequest("artigo inexistente")
	case res.StatusCode != http.StatusOK:
		return nil, httperr.Unavailable(fmt.Sprintf("serviço de catálogo respondeu %d", res.StatusCode))
	}

	var item Item
	if err := json.NewDecoder(res.Body).Decode(&item); err != nil {
		return nil, err
	}
	return &item, nil
}
