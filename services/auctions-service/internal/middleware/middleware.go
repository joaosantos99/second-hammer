package middleware

import (
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"

	"secondhammer/auctions-service/internal/httperr"
)

const (
	CtxUserID    = "userId"
	CtxUserRole  = "userRole"
	CtxRequestID = "requestId"
)

// RequestLogger regista cada pedido em JSON e propaga o X-Request-Id do gateway.
func RequestLogger(log *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		requestID := c.GetHeader("X-Request-Id")
		if requestID == "" {
			buf := make([]byte, 16)
			_, _ = rand.Read(buf)
			requestID = hex.EncodeToString(buf)
		}
		c.Set(CtxRequestID, requestID)
		c.Header("X-Request-Id", requestID)

		c.Next()

		if c.Request.URL.Path == "/health" {
			return
		}
		status := c.Writer.Status()
		level := slog.LevelInfo
		switch {
		case status >= 500:
			level = slog.LevelError
		case status >= 400:
			level = slog.LevelWarn
		}
		log.Log(c.Request.Context(), level, "pedido concluído",
			"reqId", requestID,
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", status,
			"responseTime", time.Since(start).Milliseconds(),
		)
	}
}

// Authenticate valida o token JWT localmente com o segredo partilhado.
func Authenticate(secret string) gin.HandlerFunc {
	return func(c *gin.Context) {
		header := c.GetHeader("Authorization")
		token, ok := strings.CutPrefix(header, "Bearer ")
		if !ok || token == "" {
			abort(c, httperr.Unauthorized("Token JWT em falta"))
			return
		}

		claims := jwt.MapClaims{}
		parsed, err := jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
			return []byte(secret), nil
		}, jwt.WithValidMethods([]string{"HS256"}))
		if err != nil || !parsed.Valid {
			abort(c, httperr.Unauthorized("Token JWT inválido ou expirado"))
			return
		}

		sub, _ := claims.GetSubject()
		userID, err := strconv.ParseInt(sub, 10, 64)
		if err != nil {
			abort(c, httperr.Unauthorized("Token JWT inválido"))
			return
		}
		role, _ := claims["role"].(string)

		c.Set(CtxUserID, userID)
		c.Set(CtxUserRole, role)
		c.Next()
	}
}

func abort(c *gin.Context, err *httperr.Error) {
	c.AbortWithStatusJSON(err.Status, err)
}
