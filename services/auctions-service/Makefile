.PHONY: run build test test-integration docs tidy

run:
	go run ./cmd/server

build:
	CGO_ENABLED=0 go build -o bin/auctions-service ./cmd/server

# Testes unitários; os de integração são ignorados sem TEST_DATABASE_URL.
test:
	go test ./...

# Todos os testes, com um PostgreSQL temporário em contentor.
test-integration:
	@docker run -d --rm --name secondhammer-test-db -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16-alpine >/dev/null
	@trap 'docker stop -t 1 secondhammer-test-db >/dev/null' EXIT; \
	TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/postgres go test -race -count=1 ./...

# Gera a documentação OpenAPI a partir das anotações (swaggo).
docs:
	go run github.com/swaggo/swag/cmd/swag@v1.16.6 init -g cmd/server/main.go -o docs --parseInternal

tidy:
	go mod tidy
