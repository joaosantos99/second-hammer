package httperr

import (
	"errors"
	"net/http"
)

// Error representa um erro com código HTTP, devolvido pela camada de serviços.
type Error struct {
	Status  int    `json:"-"`
	Message string `json:"error"`
}

func (e *Error) Error() string { return e.Message }

func New(status int, message string) *Error {
	return &Error{Status: status, Message: message}
}

func BadRequest(message string) *Error   { return New(http.StatusBadRequest, message) }
func Unauthorized(message string) *Error { return New(http.StatusUnauthorized, message) }
func Forbidden(message string) *Error    { return New(http.StatusForbidden, message) }
func NotFound(message string) *Error     { return New(http.StatusNotFound, message) }
func Conflict(message string) *Error     { return New(http.StatusConflict, message) }
func Unavailable(message string) *Error  { return New(http.StatusServiceUnavailable, message) }

// StatusOf devolve o código HTTP associado ao erro (500 se não for um *Error).
func StatusOf(err error) (int, string) {
	var httpErr *Error
	if errors.As(err, &httpErr) {
		return httpErr.Status, httpErr.Message
	}
	return http.StatusInternalServerError, "Erro interno do servidor"
}
