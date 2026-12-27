const { test } = require('node:test');
const assert = require('node:assert/strict');
const { useApi, api, tokenFor } = require('./helpers');
const handlers = require('../src/messaging/handlers');

useApi(() => require('../src/app'));

const [seller, buyer, watcher] = [1, 2, 3];
let nextEvent = 0;

function emit(type, data, id = `event-${(nextEvent += 1)}`) {
  return handlers[type](data, { id, type, data });
}

async function list(userId, query = '') {
  return (await api('GET', `/api/notifications?${query}`, { token: tokenFor(userId) })).body;
}

const types = async (userId) => (await list(userId)).data.map((n) => n.type).sort();

test('cada evento avisa as pessoas certas', async (t) => {
  const sale = { orderId: 7, auctionId: 5, buyerId: buyer, sellerId: seller };
  const cases = [
    ['user.registered', { userId: buyer, name: 'Ana' }, { [buyer]: ['welcome'] }],
    ['auction.created', { auctionId: 5, sellerId: seller, startingPrice: 10 }, { [seller]: ['auction_created'] }],
    ['bid.placed', { auctionId: 5, amount: 12, bidderId: buyer, previousBidderId: watcher }, { [watcher]: ['outbid'], [buyer]: [] }],
    ['bid.placed', { auctionId: 5, amount: 12, bidderId: buyer, previousBidderId: null }, { [buyer]: [] }],
    ['auction.cancelled', { auctionId: 5, sellerId: seller, watcherIds: [watcher] }, { [watcher]: ['auction_cancelled'] }],
    ['payment.completed', { ...sale, amount: 12 }, { [seller]: ['payment_received'], [buyer]: [] }],
    ['order.expired', sale, { [seller]: ['order_expired'], [buyer]: ['order_expired'] }],
    ['order.cancelled', sale, { [seller]: ['order_cancelled'], [buyer]: ['order_cancelled'] }],
  ];
  for (const [event, data, expected] of cases) {
    await t.test(event, async () => {
      await require('../src/models/notification.model').deleteMany({});
      await emit(event, data);
      for (const [userId, want] of Object.entries(expected)) assert.deepEqual(await types(userId), want);
    });
  }
});

test('fecho com vencedor: um aviso por pessoa, mesmo que o vencedor siga o leilão', async () => {
  await emit('auction.closed', { auctionId: 5, sellerId: seller, winnerId: buyer, finalPrice: 20, watcherIds: [buyer, seller, watcher] });
  assert.deepEqual(await types(buyer), ['auction_won']);
  assert.deepEqual(await types(seller), ['item_sold']);
  assert.deepEqual(await types(watcher), ['auction_ended']);
});

test('fecho sem licitações avisa o vendedor', async () => {
  await emit('auction.closed', { auctionId: 5, sellerId: seller, winnerId: null, finalPrice: 10, watcherIds: [] });
  assert.deepEqual(await types(seller), ['auction_ended']);
});

test('o mesmo evento entregue várias vezes cria uma só notificação', async () => {
  const data = { userId: buyer, name: 'Ana' };
  await Promise.all(Array.from({ length: 5 }, () => emit('user.registered', data, 'repetido')));
  assert.deepEqual(await types(buyer), ['welcome']);
});

test('as preferências silenciam apenas os tipos escolhidos', async () => {
  const token = tokenFor(buyer);
  const put = (body) => api('PUT', '/api/notifications/preferences', { token, body });
  assert.equal((await put({ mutedTypes: ['inventado'] })).status, 400);
  assert.equal((await put({})).status, 400);
  assert.deepEqual((await put({ mutedTypes: ['outbid'] })).body.mutedTypes, ['outbid']);

  await emit('bid.placed', { auctionId: 5, amount: 12, previousBidderId: buyer });
  await emit('user.registered', { userId: buyer, name: 'Ana' });
  assert.deepEqual(await types(buyer), ['welcome']);
});

test('ler e eliminar, sem acesso às notificações dos outros', async () => {
  await emit('user.registered', { userId: buyer, name: 'Ana' });
  await emit('bid.placed', { auctionId: 5, amount: 12, previousBidderId: buyer });
  const { data, unread } = await list(buyer);
  assert.equal(unread, 2);
  const path = `/api/notifications/${data[0].id}`;

  assert.equal((await api('GET', '/api/notifications')).status, 401);
  assert.equal((await api('PATCH', path, { token: tokenFor(watcher) })).status, 404);
  assert.equal((await api('DELETE', path, { token: tokenFor(watcher) })).status, 404);

  assert.equal((await api('PATCH', path, { token: tokenFor(buyer) })).body.read, true);
  assert.equal((await list(buyer, 'unread=true')).total, 1);
  assert.equal((await api('PATCH', '/api/notifications/read-all', { token: tokenFor(buyer) })).body.updated, 1);
  assert.equal((await api('DELETE', path, { token: tokenFor(buyer) })).status, 204);
  assert.equal((await list(buyer)).total, 1);
});
