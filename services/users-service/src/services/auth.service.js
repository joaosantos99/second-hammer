const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const userModel = require('../models/user.model');
const db = require('../config/database');
const outbox = require('../messaging/outbox');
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
  try {
    const user = await db.transaction(async (client) => {
      const created = await userModel.create({ name, email, passwordHash }, client);
      await outbox.enqueue(client, 'user.registered', { userId: created.id, name: created.name, email: created.email });
      return created;
    });
    outbox.wake();
    return user;
  } catch (err) {
    // Dois registos simultâneos com o mesmo email: a restrição UNIQUE decide.
    if (err.code === '23505') throw HttpError.conflict('já existe uma conta com este email');
    throw err;
  }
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
