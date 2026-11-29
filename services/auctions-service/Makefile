.PHONY: run build docs tidy

run:
	go run ./cmd/server

build:
	CGO_ENABLED=0 go build -o bin/auctions-service ./cmd/server

# Gera a documentação OpenAPI a partir das anotações (swaggo).
docs:
	go run github.com/swaggo/swag/cmd/swag@v1.16.6 init -g cmd/server/main.go -o docs --parseInternal

tidy:
	go mod tidy
