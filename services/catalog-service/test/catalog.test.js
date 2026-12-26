const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ApolloServer } = require('@apollo/server');
const { expressMiddleware } = require('@apollo/server/express4');
const { useApi, api, tokenFor } = require('./helpers');
const buildApp = require('../src/app');
const summary = require('../src/services/auctionSummary.service');

useApi(async () => {
  const apollo = new ApolloServer({
    typeDefs: require('../src/graphql/schema'),
    resolvers: require('../src/graphql/resolvers'),
  });
  await apollo.start();
  return buildApp({ graphql: expressMiddleware(apollo) });
});

const seller = tokenFor(1);
const other = tokenFor(2);
const admin = tokenFor(9, 'admin');

async function createCategory(name = 'Eletrónica') {
  return (await api('POST', '/api/categories', { token: admin, body: { name } })).body;
}

async function createItem(data = {}) {
  const category = data.category || (await createCategory()).id;
  const { body } = await api('POST', '/api/items', {
    token: seller,
    body: { title: 'Portátil ThinkPad', condition: 'good', ...data, category },
  });
  return body;
}

const getItem = async (id) => (await api('GET', `/api/items/${id}`)).body;
const created = (itemId, auctionId = 1) => ({ auctionId, itemId, startingPrice: 100, endsAt: '2027-01-12T10:00:00Z' });

test('categorias: só o administrador gere, sem nomes repetidos nem eliminação com artigos', async () => {
  assert.equal((await api('POST', '/api/categories', { token: seller, body: { name: 'X' } })).status, 403);
  assert.equal((await api('POST', '/api/categories', { token: admin, body: { name: 5 } })).status, 400);
  const category = await createCategory('Eletrónica');
  assert.equal(category.slug, 'eletronica');
  assert.equal((await api('POST', '/api/categories', { token: admin, body: { name: 'eletronica' } })).status, 409);
  await createItem({ category: category.id });
  assert.equal((await api('DELETE', `/api/categories/${category.id}`, { token: admin })).status, 409);
});

test('artigos: só o dono altera e elimina', async () => {
  const { id } = await createItem();
  assert.equal((await api('PUT', `/api/items/${id}`, { token: other, body: { title: 'X' } })).status, 403);
  assert.equal((await api('DELETE', `/api/items/${id}`, { token: other })).status, 403);
  assert.equal((await api('PUT', `/api/items/${id}`, { token: seller, body: { title: 'Novo' } })).body.title, 'Novo');
  assert.equal((await api('DELETE', `/api/items/${id}`, { token: seller })).status, 204);
  assert.equal((await api('GET', `/api/items/${id}`)).status, 404);
});

test('artigos: não aceita campos controlados pelo sistema nem dados inválidos', async () => {
  const item = await createItem({ status: 'sold', sellerId: 99 });
  assert.equal(item.status, 'available');
  assert.equal(item.sellerId, 1);
  const { id: category } = item.category;
  for (const body of [{}, { title: 'a'.repeat(141), category, condition: 'good' }, { title: 'X', category, condition: 'mau' }]) {
    assert.equal((await api('POST', '/api/items', { token: seller, body })).status, 400);
  }
});

test('pesquisa REST por texto, categoria, preço e estado', async () => {
  const item = await createItem();
  await createItem({ title: 'Cadeira', category: item.category.id });
  await summary.onAuctionCreated(created(item.id));

  const queries = ['q=thinkpad', 'status=in_auction', 'minPrice=100&maxPrice=100', `category=${item.category.id}&q=thinkpad`];
  for (const query of queries) {
    const { body } = await api('GET', `/api/items?${query}`);
    assert.deepEqual(body.data.map((i) => i.id), [item.id], query);
  }
});

test('pesquisa: filtros inválidos dão 400 e nunca chegam ao MongoDB como operadores', async () => {
  const queries = ['category=abc', 'category[$ne]=x', 'q[$gt]=', 'status=zzz', 'status[$ne]=sold', 'condition=x', 'minPrice=abc', 'maxPrice=', 'sellerId=x'];
  for (const query of queries) {
    assert.equal((await api('GET', `/api/items?${query}`)).status, 400, query);
  }
});

test('GraphQL devolve num só pedido o artigo, a categoria e o leilão', async () => {
  const item = await createItem();
  await summary.onAuctionCreated(created(item.id));
  const { body } = await api('POST', '/graphql', {
    body: {
      query: `query ($filter: ItemFilter) {
        items(filter: $filter) { total data { title category { name } auction { currentPrice bidCount } } }
      }`,
      variables: { filter: { q: 'thinkpad', status: 'in_auction', minPrice: 50, maxPrice: null } },
    },
  });
  assert.deepEqual(body.data.items, {
    total: 1,
    data: [{ title: 'Portátil ThinkPad', category: { name: 'Eletrónica' }, auction: { currentPrice: 100, bidCount: 0 } }],
  });
});

test('com leilão ativo, o artigo não pode ser alterado nem eliminado', async () => {
  const { id } = await createItem();
  await summary.onAuctionCreated(created(id));
  assert.equal((await api('PUT', `/api/items/${id}`, { token: seller, body: { title: 'X' } })).status, 409);
  assert.equal((await api('DELETE', `/api/items/${id}`, { token: seller })).status, 409);
});

test('o resumo acompanha a alteração, as licitações e o fecho do leilão', async () => {
  const { id: itemId } = await createItem();
  await summary.onAuctionCreated(created(itemId));
  await summary.onAuctionUpdated({ ...created(itemId), startingPrice: 80 });
  assert.equal((await getItem(itemId)).auction.currentPrice, 80);
  await summary.onBidPlaced({ auctionId: 1, itemId, amount: 90, bidCount: 1, endsAt: '2027-01-12T10:02:00Z' });
  await summary.onAuctionClosed({ auctionId: 1, itemId, winnerId: 2 });

  const item = await getItem(itemId);
  assert.equal(item.status, 'sold');
  assert.equal(item.auction.currentPrice, 90);
  assert.equal(item.auction.status, 'closed');
});

test('eventos repetidos ou fora de ordem não estragam o resumo', async () => {
  const { id: itemId } = await createItem();
  const bid = (amount, bidCount) => summary.onBidPlaced({ auctionId: 1, itemId, amount, bidCount, endsAt: '2027-01-12T10:00:00Z' });

  await assert.rejects(bid(110, 2), /antes de auction.created/, 'deve falhar para ser repetido mais tarde');
  await summary.onAuctionCreated(created(itemId));
  await bid(110, 2);
  await bid(105, 1);
  await bid(110, 2);
  await summary.onAuctionUpdated({ ...created(itemId), startingPrice: 50 });
  let { auction } = await getItem(itemId);
  assert.deepEqual([auction.currentPrice, auction.bidCount], [110, 2]);

  await summary.onAuctionClosed({ auctionId: 1, itemId, winnerId: 2 });
  await summary.onAuctionCreated(created(itemId));
  assert.equal((await getItem(itemId)).status, 'sold', 'um auction.created repetido não reabre o leilão');
});

test('o artigo fica disponível se o leilão falhar, mas não se já estiver noutro leilão', async () => {
  const { id: itemId } = await createItem();
  await summary.onAuctionCreated(created(itemId, 1));
  await summary.onAuctionCancelled({ auctionId: 1, itemId });
  assert.equal((await getItem(itemId)).status, 'available');

  await summary.onAuctionCreated(created(itemId, 2));
  await summary.onAuctionClosed({ auctionId: 2, itemId, winnerId: null });
  assert.equal((await getItem(itemId)).status, 'available', 'sem licitações');

  await summary.onAuctionCreated(created(itemId, 3));
  await summary.onAuctionClosed({ auctionId: 3, itemId, winnerId: 2 });
  await summary.onSaleFailed({ auctionId: 3 });
  assert.equal((await getItem(itemId)).status, 'available', 'encomenda não paga');

  await summary.onAuctionCreated(created(itemId, 4));
  await summary.onSaleFailed({ auctionId: 3 });
  assert.equal((await getItem(itemId)).status, 'in_auction');
});
