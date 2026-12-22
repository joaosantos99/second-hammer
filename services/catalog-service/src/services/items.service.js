const mongoose = require('mongoose');
const Item = require('../models/item.model');
const Category = require('../models/category.model');
const HttpError = require('../utils/httpError');

const EDITABLE_FIELDS = ['title', 'description', 'category', 'condition', 'photos', 'attributes'];

function toNumber(name, value) {
  const number = value === '' ? NaN : Number(value);
  if (!Number.isFinite(number)) throw HttpError.badRequest(`${name} deve ser um número`);
  return number;
}

function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) throw HttpError.badRequest(`${name} deve ser um de: ${allowed.join(', ')}`);
}

// Os filtros vêm do URL ou do GraphQL. Validar os tipos impede também que ?category[$ne]=x
// chegue ao MongoDB como operador.
function buildFilter({ q, category, condition, status, minPrice, maxPrice, sellerId }) {
  if (q && typeof q !== 'string') throw HttpError.badRequest('q deve ser texto');
  if (category && (typeof category !== 'string' || !mongoose.isValidObjectId(category))) {
    throw HttpError.badRequest('category deve ser um id válido');
  }
  if (condition) oneOf('condition', condition, Item.CONDITIONS);
  if (status) oneOf('status', status, Item.STATUSES);

  const filter = {};
  if (q) filter.$text = { $search: q };
  if (category) filter.category = category;
  if (condition) filter.condition = condition;
  if (status) filter.status = status;
  if (sellerId) filter.sellerId = toNumber('sellerId', sellerId);
  if (minPrice != null || maxPrice != null) {
    filter['auction.currentPrice'] = {};
    if (minPrice != null) filter['auction.currentPrice'].$gte = toNumber('minPrice', minPrice);
    if (maxPrice != null) filter['auction.currentPrice'].$lte = toNumber('maxPrice', maxPrice);
  }
  return filter;
}

async function search(params, { page = 1, limit = 20 } = {}) {
  const filter = buildFilter(params);
  const [data, total] = await Promise.all([
    Item.find(filter)
      .populate('category')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Item.countDocuments(filter),
  ]);
  return { data, page, limit, total };
}

async function getById(id) {
  const item = await Item.findById(id).populate('category');
  if (!item) throw HttpError.notFound('artigo não encontrado');
  return item;
}

async function ensureCategory(categoryId) {
  if (!(await Category.exists({ _id: categoryId }))) {
    throw HttpError.badRequest('categoria inexistente');
  }
}

async function create(sellerId, data) {
  await ensureCategory(data.category);
  const item = await Item.create({ ...pick(data), sellerId });
  return item.populate('category');
}

async function update(id, user, data) {
  const item = await getOwned(id, user);
  if (item.status !== 'available') {
    throw HttpError.conflict('só é possível alterar artigos que não estão em leilão');
  }
  if (data.category) await ensureCategory(data.category);

  item.set(pick(data));
  await item.save();
  return item.populate('category');
}

async function remove(id, user) {
  const item = await getOwned(id, user);
  if (item.status === 'in_auction') {
    throw HttpError.conflict('o artigo tem um leilão ativo');
  }
  await item.deleteOne();
}

async function getOwned(id, user) {
  const item = await Item.findById(id);
  if (!item) throw HttpError.notFound('artigo não encontrado');
  if (item.sellerId !== user.id && user.role !== 'admin') {
    throw HttpError.forbidden('o artigo pertence a outro utilizador');
  }
  return item;
}

function pick(data) {
  return Object.fromEntries(
    Object.entries(data).filter(([key, value]) => EDITABLE_FIELDS.includes(key) && value !== undefined),
  );
}

module.exports = { buildFilter, search, getById, create, update, remove };
