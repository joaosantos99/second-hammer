const jwt = require('jsonwebtoken');
const config = require('../config');
const HttpError = require('../utils/httpError');

// Valida o token JWT localmente, sem depender de outro serviço.
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(HttpError.unauthorized('Token JWT em falta'));
  }

  try {
    const payload = jwt.verify(token, config.jwt.secret);
    req.user = { id: Number(payload.sub), role: payload.role, name: payload.name };
    return next();
  } catch (err) {
    return next(HttpError.unauthorized('Token JWT inválido ou expirado'));
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return next(HttpError.forbidden());
    }
    return next();
  };
}

module.exports = { authenticate, requireRole };
