package config

import (
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ServiceName       string
	Port              string
	DatabaseURL       string
	RabbitMQURLs      []string
	EventsExchange    string
	QueueName         string
	JWTSecret         string
	CatalogServiceURL string
	CatalogTimeout    time.Duration
	CloseInterval     time.Duration
	// Uma licitação feita nos últimos AntiSnipingWindow prolonga o leilão por AntiSnipingWindow (RF12).
	AntiSnipingWindow time.Duration
	LogLevel          string
}

func Load() Config {
	return Config{
		ServiceName:       "auctions-service",
		Port:              getEnv("PORT", "3000"),
		DatabaseURL:       withPassword(getEnv("DATABASE_URL", "postgres://secondhammer:secondhammer@localhost:5432/auctions_db"), "db_password"),
		RabbitMQURLs:      strings.Split(withPassword(getEnv("RABBITMQ_URLS", "amqp://guest:guest@localhost:5672/"), "rabbitmq_password"), ","),
		EventsExchange:    getEnv("EVENTS_EXCHANGE", "secondhammer.events"),
		QueueName:         "auctions-service.events",
		JWTSecret:         readSecret("jwt_secret", getEnv("JWT_SECRET", "dev-secret")),
		CatalogServiceURL: getEnv("CATALOG_SERVICE_URL", "http://localhost:3001"),
		CatalogTimeout:    time.Duration(getInt("CATALOG_TIMEOUT_MS", 2000)) * time.Millisecond,
		CloseInterval:     time.Duration(getInt("CLOSE_INTERVAL_MS", 5000)) * time.Millisecond,
		AntiSnipingWindow: 2 * time.Minute,
		LogLevel:          getEnv("LOG_LEVEL", "info"),
	}
}

// readSecret lê um Docker secret (/run/secrets/<nome>) e usa o valor por omissão se não existir.
func readSecret(name, fallback string) string {
	data, err := os.ReadFile("/run/secrets/" + name)
	if err != nil {
		return fallback
	}
	return strings.TrimSpace(string(data))
}

// withPassword substitui {password} no URL pela palavra-passe guardada no Docker secret.
func withPassword(address, secret string) string {
	return strings.ReplaceAll(address, "{password}", url.PathEscape(readSecret(secret, "secondhammer")))
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok && value != "" {
		return value
	}
	return fallback
}

func getInt(key string, fallback int) int {
	value, err := strconv.Atoi(os.Getenv(key))
	if err != nil {
		return fallback
	}
	return value
}
