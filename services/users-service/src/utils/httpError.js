class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }

  static badRequest(message = 'Pedido inválido', details) {
    return new HttpError(400, message, details);
  }

  static unauthorized(message = 'Não autenticado') {
    return new HttpError(401, message);
  }

  static forbidden(message = 'Sem permissão') {
    return new HttpError(403, message);
  }

  static notFound(message = 'Recurso não encontrado') {
    return new HttpError(404, message);
  }

  static conflict(message = 'Conflito') {
    return new HttpError(409, message);
  }

  static notImplemented(message = 'Ainda não implementado') {
    return new HttpError(501, message);
  }
}

module.exports = HttpError;
