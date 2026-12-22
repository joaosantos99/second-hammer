const HttpError = require('../utils/httpError');

function notFound(req, res, next) {
  next(HttpError.notFound(`Rota ${req.method} ${req.originalUrl} não existe`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Dados recusados pelo esquema do Mongoose (tamanho, tipo) são um erro do pedido.
  const invalidData = err.name === 'ValidationError' || err.name === 'CastError';
  const status = err.status || (invalidData ? 400 : 500);
  if (status >= 500) {
    req.log.error({ err }, 'erro interno');
  }
  res.status(status).json({
    error: status >= 500 && !(err instanceof HttpError) ? 'Erro interno do servidor' : err.message,
    ...(err.details && { details: err.details }),
  });
}

module.exports = { notFound, errorHandler };
