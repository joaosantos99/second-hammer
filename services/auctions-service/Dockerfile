FROM golang:1.25-alpine AS build

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/auctions-service ./cmd/server

FROM alpine:3.20

RUN adduser -D -H app && apk add --no-cache wget
COPY --from=build /out/auctions-service /usr/local/bin/auctions-service

USER app
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

ENTRYPOINT ["auctions-service"]
