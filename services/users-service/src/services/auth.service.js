const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const userModel = require('../models/user.model');
const publisher = require('../messaging/publisher');
const HttpError = require('../utils/httpError');

function signToken(user) {
  return jwt.sign({ role: user.role, name: user.name }, config.jwt.secret, {
    subject: String(user.id),
    expiresIn: config.jwt.expiresIn,
  });
}

async function register({ name, email, password }) {
  const existing = await userModel.findByEmail(email);
  if (existing) {
    throw HttpError.conflict('já existe uma conta com este email');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await userModel.create({ name, email, passwordHash });

  publisher.publish('user.registered', { userId: user.id, name: user.name, email: user.email });
  return user;
}

async function login({ email, password }) {
  const user = await userModel.findByEmail(email, { withPassword: true });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw HttpError.unauthorized('credenciais inválidas');
  }
  if (user.status === 'suspended') {
    throw HttpError.forbidden('conta suspensa');
  }

  return {
    token: signToken(user),
    tokenType: 'Bearer',
    expiresIn: config.jwt.expiresIn,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  };
}

module.exports = { register, login };
