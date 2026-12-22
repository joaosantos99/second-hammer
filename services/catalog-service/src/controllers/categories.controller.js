const mongoose = require('mongoose');
const categoriesService = require('../services/categories.service');
const HttpError = require('../utils/httpError');

function parseId(id) {
  if (!mongoose.isValidObjectId(id)) throw HttpError.badRequest('id inválido');
  return id;
}

async function list(req, res, next) {
  try {
    res.json(await categoriesService.list());
  } catch (err) {
    next(err);
  }
}

async function getById(req, res, next) {
  try {
    res.json(await categoriesService.getById(parseId(req.params.id)));
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const { name, description } = req.body || {};
    if (!name || typeof name !== 'string') throw HttpError.badRequest('name é obrigatório e deve ser texto');
    const category = await categoriesService.create({ name, description });
    res.status(201).location(`/api/categories/${category.id}`).json(category);
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const { name, description } = req.body || {};
    if (name !== undefined && (!name || typeof name !== 'string')) throw HttpError.badRequest('name deve ser texto');
    res.json(await categoriesService.update(parseId(req.params.id), { name, description }));
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await categoriesService.remove(parseId(req.params.id));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

module.exports = { list, getById, create, update, remove };
