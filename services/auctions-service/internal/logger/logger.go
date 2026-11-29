package logger

import (
	"log/slog"
	"os"
	"strings"
)

// New cria um logger JSON com o mesmo formato base dos serviços Node.js (pino),
// incluindo sempre o campo service para facilitar a agregação dos logs.
func New(service, level string) *slog.Logger {
	var lvl slog.Level
	switch strings.ToLower(level) {
	case "debug":
		lvl = slog.LevelDebug
	case "warn":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		lvl = slog.LevelInfo
	}

	handler := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: lvl,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.MessageKey {
				a.Key = "msg"
			}
			return a
		},
	})

	return slog.New(handler).With("service", service)
}
