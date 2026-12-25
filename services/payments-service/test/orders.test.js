const { test } = require('node:test');
const assert = require('node:assert/strict');
const { db, useApi, api, tokenFor, outboxEvents } = require('./helpers');
const ordersService = require('../src/services/orders.service');
const outbox = require('../src/messaging/outbox');

useApi(['orders', 'payments', 'outbox']);

const buyer = tokenFor(1);
const seller = tokenFor(2);
const stranger = tokenFor(3);
const admin = tokenFor(4, 'admin');

const auctionClosed = { auctionId: 10, itemId: 'item-1', winnerId: 1, sellerId: 2, finalPrice: 150.5 };
const createOrder = (data = {}) => ordersService.createFromAuction({ ...auctionClosed, ...data });
const pay = (id, token = buyer, method = 'mbway') =>
  api('POST', `/api/orders/${id}/payments`, { token, body: { method } });
const countPayments = async () => (await db.query('SELECT COUNT(*)::int AS n FROM payments')).rows[0].n;

test('o fecho do leilão cria uma encomenda com 48 horas para pagar', async () => {
  const order = await createOrder();
  assert.equal(order.status, 'pending');
  assert.equal(order.amount, 150.5);
  assert.equal(Math.round((order.dueAt - order.createdAt) / 3600000), 48);
});

test('o evento repetido não cria outra encomenda, e sem vencedor não há encomenda', async () => {
  await createOrder();
  await createOrder();
  await createOrder({ auctionId: 11, winnerId: null });
  const { body } = await api('GET', '/api/orders', { token: buyer });
  assert.equal(body.length, 1);
});

test('percurso normal: pagar e enviar', async () => {
  const { id } = await createOrder();
  assert.equal((await pay(id)).status, 201);
  const shipped = await api('PATCH', `/api/orders/${id}`, { token: seller, body: { status: 'shipped' } });
  assert.equal(shipped.body.status, 'shipped');
  const [event] = await outboxEvents('payment.completed');
  assert.deepEqual(event.data, { orderId: id, auctionId: '10', buyerId: 1, sellerId: 2, amount: 150.5 });
});

test('pagamentos simultâneos: só um é aceite', async () => {
  const { id } = await createOrder();
  const results = await Promise.all(Array.from({ length: 8 }, () => pay(id)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, ...Array(7).fill(409)]);
  assert.equal(await countPayments(), 1);
  assert.equal((await outboxEvents('payment.completed')).length, 1);
});

test('se o evento não puder ser gravado, o pagamento é anulado', async (t) => {
  const { id } = await createOrder();
  t.mock.method(outbox, 'enqueue', async () => {
    throw new Error('falha simulada');
  });
  assert.equal((await pay(id)).status, 500);
  assert.equal((await ordersService.getById(id, { id: 1 })).status, 'pending');
  assert.equal(await countPayments(), 0);
});

test('cada operação só é permitida a quem deve', async () => {
  const { id } = await createOrder();
  const ship = (token) => api('PATCH', `/api/orders/${id}`, { token, body: { status: 'shipped' } });

  assert.equal((await api('GET', `/api/orders/${id}`)).status, 401);
  assert.equal((await api('GET', `/api/orders/${id}`, { token: stranger })).status, 403);
  assert.equal((await pay(id, seller)).status, 403);
  assert.equal((await pay(id, buyer, 'dinheiro')).status, 400);
  assert.equal((await ship(seller)).status, 409, 'enviar antes de paga');
  assert.equal((await api('DELETE', `/api/orders/${id}`, { token: buyer })).status, 403);
  await pay(id);
  assert.equal((await ship(buyer)).status, 403);
  assert.equal((await api('DELETE', `/api/orders/${id}`, { token: admin })).status, 409, 'anular depois de paga');
});

test('anular uma encomenda pendente publica order.cancelled', async () => {
  const { id } = await createOrder();
  assert.equal((await api('DELETE', `/api/orders/${id}`, { token: admin })).status, 204);
  assert.equal((await outboxEvents('order.cancelled'))[0].data.auctionId, '10');
  assert.equal((await pay(id)).status, 409);
});

test('expiram apenas as encomendas por pagar fora do prazo, e uma só vez', async () => {
  const late = await createOrder({ auctionId: 1 });
  const paid = await createOrder({ auctionId: 2 });
  await createOrder({ auctionId: 3 });
  await pay(paid.id);
  await db.query("UPDATE orders SET due_at = NOW() - INTERVAL '1 minute' WHERE id = ANY($1)", [[late.id, paid.id]]);

  const counts = await Promise.all(Array.from({ length: 4 }, () => ordersService.expireOverdue()));

  assert.equal(counts.reduce((a, b) => a + b), 1);
  assert.deepEqual((await outboxEvents('order.expired')).map((e) => e.data.orderId), [late.id]);
});

test('lista por papel e estado, e recusa estados e ids inválidos', async () => {
  const { id } = await createOrder();
  const list = async (query, token) => (await api('GET', `/api/orders?${query}`, { token })).body.map((o) => o.id);
  assert.deepEqual(await list('role=seller', seller), [id]);
  assert.deepEqual(await list('role=buyer', seller), []);
  assert.deepEqual(await list('status=paid', buyer), []);
  assert.equal((await api('GET', '/api/orders?status=zzz', { token: buyer })).status, 400);
  assert.equal((await api('GET', '/api/orders/99999999999', { token: buyer })).status, 400);
});
