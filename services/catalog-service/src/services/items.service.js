const Item = require('../models/item.model');
const Category = require('../models/category.model');
const HttpError = require('../utils/httpError');

const EDITABLE_FIELDS = ['title', 'description', 'category', 'condition', 'photos', 'attributes'];

function buildFilter({ q, category, condition, status, minPrice, maxPrice, sellerId }) {
  const filter = {};
  if (q) filter.$text = { $search: q };
  if (category) filter.category = category;
  if (condition) filter.condition = condition;
  if (status) filter.status = status;
  if (sellerId) filter.sellerId = Number(sellerId);
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter['auction.currentPrice'] = {};
    if (minPrice !== undefined) filter['auction.currentPrice'].$gte = Number(minPrice);
    if (maxPrice !== undefined) filter['auction.currentPrice'].$lte = Number(maxPrice);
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

module.exports = { search, getById, create, update, remove };
