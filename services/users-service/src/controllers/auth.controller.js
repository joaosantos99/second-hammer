const authService = require('../services/auth.service');
const HttpError = require('../utils/httpError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function register(req, res, next) {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) {
      throw HttpError.badRequest('name, email e password são obrigatórios');
    }
    if (!EMAIL_REGEX.test(email)) {
      throw HttpError.badRequest('email inválido');
    }
    if (password.length < 8) {
      throw HttpError.badRequest('a password deve ter pelo menos 8 caracteres');
    }

    const user = await authService.register({ name, email, password });
    res.status(201).location(`/api/users/${user.id}`).json(user);
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      throw HttpError.badRequest('email e password são obrigatórios');
    }

    const result = await authService.login({ email, password });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { register, login };
