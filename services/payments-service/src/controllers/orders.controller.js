const ordersService = require('../services/orders.service');
const HttpError = require('../utils/httpError');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw HttpError.badRequest('id inválido');
  return id;
}

async function list(req, res, next) {
  try {
    const role = req.query.role === 'seller' ? 'seller' : 'buyer';
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    res.json(await ordersService.listForUser(req.user, { role, status: req.query.status, page, limit }));
  } catch (err) {
    next(err);
  }
}

async function getById(req, res, next) {
  try {
    res.json(await ordersService.getById(parseId(req.params.id), req.user));
  } catch (err) {
    next(err);
  }
}

async function pay(req, res, next) {
  try {
    const id = parseId(req.params.id);
    const result = await ordersService.pay(id, req.user, req.body || {});
    res.status(201).location(`/api/orders/${id}`).json(result);
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const { status } = req.body || {};
    if (status !== 'shipped') throw HttpError.badRequest("o único estado permitido é 'shipped'");
    res.json(await ordersService.markShipped(parseId(req.params.id), req.user));
  } catch (err) {
    next(err);
  }
}

async function cancel(req, res, next) {
  try {
    await ordersService.cancel(parseId(req.params.id));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

module.exports = { list, getById, pay, update, cancel };
