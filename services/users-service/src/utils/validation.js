const HttpError = require('./httpError');

function validateName(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 120) {
    throw HttpError.badRequest('name é obrigatório e deve ser texto com até 120 caracteres');
  }
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw HttpError.badRequest('a password deve ser texto com pelo menos 8 caracteres');
  }
}

module.exports = { validateName, validatePassword };
