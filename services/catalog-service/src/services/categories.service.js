const Category = require('../models/category.model');
const Item = require('../models/item.model');
const HttpError = require('../utils/httpError');

function slugify(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function list() {
  return Category.find().sort({ name: 1 });
}

async function getById(id) {
  const category = await Category.findById(id);
  if (!category) throw HttpError.notFound('categoria não encontrada');
  return category;
}

async function create({ name, description }) {
  const slug = slugify(name);
  if (await Category.exists({ slug })) {
    throw HttpError.conflict('já existe uma categoria com este nome');
  }
  return Category.create({ name, slug, description });
}

async function update(id, { name, description }) {
  const changes = {};
  if (name) Object.assign(changes, { name, slug: slugify(name) });
  if (description !== undefined) changes.description = description;

  const category = await Category.findByIdAndUpdate(id, changes, { new: true, runValidators: true });
  if (!category) throw HttpError.notFound('categoria não encontrada');
  return category;
}

async function remove(id) {
  if (await Item.exists({ category: id })) {
    throw HttpError.conflict('a categoria tem artigos associados');
  }
  const category = await Category.findByIdAndDelete(id);
  if (!category) throw HttpError.notFound('categoria não encontrada');
}

module.exports = { list, getById, create, update, remove };
