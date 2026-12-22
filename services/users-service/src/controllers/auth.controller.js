const authService = require('../services/auth.service');
const HttpError = require('../utils/httpError');
const { validateName, validatePassword } = require('../utils/validation');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function register(req, res, next) {
  try {
    const { name, email, password } = req.body || {};
    validateName(name);
    if (typeof email !== 'string' || email.length > 255 || !EMAIL_REGEX.test(email)) {
      throw HttpError.badRequest('email inválido');
    }
    validatePassword(password);

    const user = await authService.register({ name, email, password });
    res.status(201).location(`/api/users/${user.id}`).json(user);
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      throw HttpError.badRequest('email e password são obrigatórios e devem ser texto');
    }

    const result = await authService.login({ email, password });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { register, login };
