const usersService = require('../services/users.service');
const HttpError = require('../utils/httpError');
const { validateName, validatePassword } = require('../utils/validation');

const MAX_ID = 2 ** 31 - 1; // INTEGER do PostgreSQL

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > MAX_ID) {
    throw HttpError.badRequest('id inválido');
  }
  return id;
}

async function getMe(req, res, next) {
  try {
    res.json(await usersService.getById(req.user.id));
  } catch (err) {
    next(err);
  }
}

async function updateMe(req, res, next) {
  try {
    const { name, password } = req.body || {};
    if (name === undefined && password === undefined) {
      throw HttpError.badRequest('indique pelo menos name ou password');
    }
    if (name !== undefined) validateName(name);
    if (password !== undefined) validatePassword(password);
    res.json(await usersService.update(req.user.id, { name, password }));
  } catch (err) {
    next(err);
  }
}

async function deleteMe(req, res, next) {
  try {
    await usersService.remove(req.user.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

async function getPublicProfile(req, res, next) {
  try {
    res.json(await usersService.getPublicProfile(parseId(req.params.id)));
  } catch (err) {
    next(err);
  }
}

async function list(req, res, next) {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    res.json(await usersService.list({ page, limit }));
  } catch (err) {
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const { status } = req.body || {};
    if (!['active', 'suspended'].includes(status)) {
      throw HttpError.badRequest("status deve ser 'active' ou 'suspended'");
    }
    res.json(await usersService.updateStatus(parseId(req.params.id), status));
  } catch (err) {
    next(err);
  }
}

module.exports = { getMe, updateMe, deleteMe, getPublicProfile, list, updateStatus };
