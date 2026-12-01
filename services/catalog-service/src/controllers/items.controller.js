const mongoose = require('mongoose');
const itemsService = require('../services/items.service');
const { CONDITIONS } = require('../models/item.model');
const HttpError = require('../utils/httpError');

function parseId(id) {
  if (!mongoose.isValidObjectId(id)) throw HttpError.badRequest('id inválido');
  return id;
}

function validateItem(body, { partial = false } = {}) {
  const errors = [];
  if (!partial || body.title !== undefined) {
    if (!body.title || typeof body.title !== 'string') errors.push('title é obrigatório');
  }
  if (!partial || body.category !== undefined) {
    if (!mongoose.isValidObjectId(body.category)) errors.push('category deve ser um id válido');
  }
  if (!partial || body.condition !== undefined) {
    if (!CONDITIONS.includes(body.condition)) errors.push(`condition deve ser um de: ${CONDITIONS.join(', ')}`);
  }
  if (body.photos !== undefined && !Array.isArray(body.photos)) errors.push('photos deve ser uma lista');
  if (errors.length) throw HttpError.badRequest('dados do artigo inválidos', errors);
}

async function list(req, res, next) {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    res.json(await itemsService.search(req.query, { page, limit }));
  } catch (err) {
    next(err);
  }
}

async function getById(req, res, next) {
  try {
    res.json(await itemsService.getById(parseId(req.params.id)));
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    validateItem(req.body || {});
    const item = await itemsService.create(req.user.id, req.body);
    res.status(201).location(`/api/items/${item.id}`).json(item);
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    validateItem(req.body || {}, { partial: true });
    res.json(await itemsService.update(parseId(req.params.id), req.user, req.body));
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await itemsService.remove(parseId(req.params.id), req.user);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

module.exports = { list, getById, create, update, remove };
