// Percurso completo através do gateway, com a stack a correr:
//   ADMIN_PASSWORD=... node --test tests/e2e/flow.test.js
// Com E2E_CLOSE=1 espera também pelo fecho do leilão (cerca de 6 minutos), paga e envia.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const baseUrl = process.env.BASE_URL || 'http://localhost:8080';
const run = Date.now();

async function api(method, path, { body, token, expect = 200 } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  assert.equal(res.status, expect, `${method} ${path}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// Os eventos são assíncronos: repete até a condição se verificar.
async function eventually(description, check, seconds = 15) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const result = await check();
    if (result) return result;
    assert.ok(Date.now() < deadline, `não aconteceu a tempo: ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

const login = async (email, password) => (await api('POST', '/api/auth/login', { body: { email, password } })).token;

async function newUser(name) {
  const user = { name, email: `${name}-${run}@example.com`, password: 'password123' };
  await api('POST', '/api/auth/register', { body: user, expect: 201 });
  return login(user.email, user.password);
}

const notified = (token, type) =>
  eventually(`notificação ${type}`, async () =>
    (await api('GET', '/api/notifications?limit=100', { token })).data.find((n) => n.type === type),
  );

test('do registo à venda', async (t) => {
  assert.ok(process.env.ADMIN_PASSWORD, 'definir ADMIN_PASSWORD com a palavra-passe do administrador');
  let seller, buyer, rival, admin, category, item, auction;
  const itemStatus = (status) =>
    eventually(`artigo ${status}`, async () => (await api('GET', `/api/items/${item.id}`)).status === status);

  await t.test('contas e autenticação', async () => {
    [seller, buyer, rival] = await Promise.all(['vendedor', 'comprador', 'rival'].map(newUser));
    admin = await login(process.env.ADMIN_EMAIL || 'admin@secondhammer.local', process.env.ADMIN_PASSWORD);
    await notified(buyer, 'welcome');
  });

  await t.test('publicar artigo e criar leilão', async () => {
    category = await api('POST', '/api/categories', { token: admin, body: { name: `E2E ${run}` }, expect: 201 });
    item = await api('POST', '/api/items', {
      token: seller,
      body: { title: `Artigo ${run}`, category: category.id, condition: 'good' },
      expect: 201,
    });
    auction = await api('POST', '/api/auctions', {
      token: seller,
      body: { itemId: item.id, startingPrice: 50, minIncrement: 5, endsAt: new Date(Date.now() + 330_000).toISOString() },
      expect: 201,
    });
    await itemStatus('in_auction');
  });

  await t.test('alterar o leilão atualiza a pesquisa GraphQL', async () => {
    await api('PATCH', `/api/auctions/${auction.id}`, { token: seller, body: { startingPrice: 40 } });
    const query = `{ item(id: "${item.id}") { auction { currentPrice } } }`;
    await eventually('preço no catálogo', async () => {
      const { data } = await api('POST', '/graphql', { body: { query } });
      return data.item.auction.currentPrice === 40;
    });
  });

  await t.test('licitar, com as regras aplicadas', async () => {
    const bid = (token, amount, expect) => api('POST', `/api/auctions/${auction.id}/bids`, { token, body: { amount }, expect });
    await bid(seller, 40, 403);
    await bid(rival, 39, 400);
    await bid(rival, 40, 201);
    await bid(buyer, 44, 400);
    await bid(buyer, 45, 201);
    await notified(rival, 'outbid');
    await api('DELETE', `/api/auctions/${auction.id}`, { token: seller, expect: 409 });
    assert.equal((await api('GET', `/api/auctions/${auction.id}`)).highestBid.amount, 45);
  });

  await t.test('fecho, pagamento e envio', { skip: !process.env.E2E_CLOSE && 'definir E2E_CLOSE=1' }, async () => {
    const order = await eventually(
      'encomenda',
      async () => (await api('GET', '/api/orders', { token: buyer })).find((o) => o.auctionId === String(auction.id)),
      400,
    );
    assert.equal(order.amount, 45);
    await itemStatus('sold');
    await notified(buyer, 'auction_won');
    await api('POST', `/api/orders/${order.id}/payments`, { token: buyer, body: { method: 'card' }, expect: 201 });
    await notified(seller, 'payment_received');
    await api('PATCH', `/api/orders/${order.id}`, { token: seller, body: { status: 'shipped' } });
    await eventually('leilão liquidado', async () => (await api('GET', `/api/auctions/${auction.id}`)).status === 'settled');
  });
});
