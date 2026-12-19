const crypto = require('crypto');
const config = require('../config');
const orderModel = require('../models/order.model');
const paymentModel = require('../models/payment.model');
const db = require('../config/database');
const outbox = require('../messaging/outbox');
const logger = require('../config/logger');
const HttpError = require('../utils/httpError');

const PAYMENT_METHODS = ['card', 'mbway', 'multibanco'];

function eventData(order) {
  return { orderId: order.id, auctionId: order.auctionId, buyerId: order.buyerId, sellerId: order.sellerId };
}

function ensureParticipant(order, user) {
  const isParticipant = order.buyerId === user.id || order.sellerId === user.id;
  if (!isParticipant && user.role !== 'admin') {
    throw HttpError.forbidden('a encomenda pertence a outro utilizador');
  }
}

async function getById(id, user) {
  const order = await orderModel.findById(id);
  if (!order) throw HttpError.notFound('encomenda não encontrada');
  ensureParticipant(order, user);
  return order;
}

function listForUser(user, { role, status, page, limit }) {
  return orderModel.listForUser(user.id, { role, status, offset: (page - 1) * limit, limit });
}

// Chamado quando chega o evento auction.closed com vencedor.
async function createFromAuction({ auctionId, itemId, winnerId, sellerId, finalPrice }) {
  if (!winnerId) return null;
  const dueAt = new Date(Date.now() + config.paymentWindowHours * 3600 * 1000);
  const order = await orderModel.createFromAuction({
    auctionId: String(auctionId),
    itemId: String(itemId),
    buyerId: winnerId,
    sellerId,
    amount: finalPrice,
    dueAt,
  });
  if (order) logger.info({ orderId: order.id, auctionId }, 'encomenda criada');
  return order;
}

// Pagamento simulado: não há integração com um fornecedor real.
async function pay(id, user, { method }) {
  if (!PAYMENT_METHODS.includes(method)) {
    throw HttpError.badRequest(`method deve ser um de: ${PAYMENT_METHODS.join(', ')}`);
  }
  const order = await getById(id, user);
  if (order.buyerId !== user.id) throw HttpError.forbidden('só o comprador pode pagar');
  if (order.status !== 'pending') throw HttpError.conflict(`encomenda no estado ${order.status}`);

  // Estado da encomenda, pagamento e evento são gravados em conjunto.
  const result = await db.transaction(async (client) => {
    const paid = await orderModel.transition(id, 'pending', 'paid', { paidAt: true }, client);
    if (!paid) throw HttpError.conflict('a encomenda já não está pendente');

    const payment = await paymentModel.create(
      { orderId: id, amount: order.amount, method, reference: `SIM-${crypto.randomUUID()}` },
      client,
    );
    await outbox.enqueue(client, 'payment.completed', { ...eventData(paid), amount: paid.amount });
    return { order: paid, payment };
  });
  outbox.wake();
  return result;
}

async function markShipped(id, user) {
  const order = await getById(id, user);
  if (order.sellerId !== user.id) throw HttpError.forbidden('só o vendedor pode marcar como enviada');
  const shipped = await orderModel.transition(id, 'paid', 'shipped', { shippedAt: true });
  if (!shipped) throw HttpError.conflict('só encomendas pagas podem ser enviadas');
  return shipped;
}

async function cancel(id) {
  const order = await orderModel.findById(id);
  if (!order) throw HttpError.notFound('encomenda não encontrada');
  const cancelled = await db.transaction(async (client) => {
    const updated = await orderModel.transition(id, 'pending', 'cancelled', {}, client);
    if (!updated) throw HttpError.conflict('só encomendas pendentes podem ser anuladas');
    await outbox.enqueue(client, 'order.cancelled', eventData(updated));
    return updated;
  });
  outbox.wake();
  return cancelled;
}

async function expireOverdue() {
  const count = await db.transaction(async (client) => {
    const expired = await orderModel.expireOverdue(client);
    for (const order of expired) await outbox.enqueue(client, 'order.expired', eventData(order));
    return expired.length;
  });
  if (count > 0) outbox.wake();
  return count;
}

module.exports = { getById, listForUser, createFromAuction, pay, markShipped, cancel, expireOverdue };
