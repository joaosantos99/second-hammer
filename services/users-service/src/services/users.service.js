const bcrypt = require('bcryptjs');
const userModel = require('../models/user.model');
const config = require('../config');
const logger = require('../config/logger');
const HttpError = require('../utils/httpError');

async function getById(id) {
  const user = await userModel.findById(id);
  if (!user) throw HttpError.notFound('utilizador não encontrado');
  return user;
}

async function getPublicProfile(id) {
  const user = await getById(id);
  return { id: user.id, name: user.name, createdAt: user.createdAt };
}

async function update(id, { name, password }) {
  const changes = {};
  if (name) changes.name = name;
  if (password) {
    if (password.length < 8) {
      throw HttpError.badRequest('a password deve ter pelo menos 8 caracteres');
    }
    changes.passwordHash = await bcrypt.hash(password, 10);
  }
  const user = await userModel.update(id, changes);
  if (!user) throw HttpError.notFound('utilizador não encontrado');
  return user;
}

async function remove(id) {
  const deleted = await userModel.remove(id);
  if (!deleted) throw HttpError.notFound('utilizador não encontrado');
}

function list({ page, limit }) {
  return userModel.list({ offset: (page - 1) * limit, limit }).then(({ rows, total }) => ({
    data: rows,
    page,
    limit,
    total,
  }));
}

async function updateStatus(id, status) {
  const user = await userModel.update(id, { status });
  if (!user) throw HttpError.notFound('utilizador não encontrado');
  return user;
}

// Cria a conta de administrador inicial; o registo público só cria contas com papel 'user'.
async function ensureAdmin() {
  const { email, password } = config.admin;
  if (!password) {
    logger.warn('admin_password não definido: conta de administrador não criada');
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await userModel.createAdminIfMissing({ name: 'Administrador', email, passwordHash });
  if (admin) logger.info({ userId: admin.id }, 'conta de administrador criada');
}

module.exports = { getById, getPublicProfile, update, remove, list, updateStatus, ensureAdmin };
