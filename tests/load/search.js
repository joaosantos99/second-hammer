// Pesquisa no catálogo: 50 utilizadores em simultâneo, metade dos pedidos em REST e metade em GraphQL.
import { Rate } from 'k6/metrics';
import { api, check, createItems, must, options as build } from './lib.js';

const errors = new Rate('erros');

export const options = build({
  erros: ['rate<0.01'],
  'http_req_duration{name:REST}': ['p(95)<500'],
  'http_req_duration{name:GraphQL}': ['p(95)<500'],
});

const query = `query ($filter: ItemFilter) {
  items(filter: $filter) { total data { id title category { name } auction { currentPrice bidCount } } }
}`;

export function setup() {
  const run = Date.now();
  return { run, ...createItems(run, 40) };
}

export default function search({ category }) {
  const rest = api('GET', `/api/items?category=${category}&q=artigo`, { tags: { name: 'REST' } });
  errors.add(rest.status !== 200);
  if (rest.status === 200) check(rest, { 'REST encontra os 40 artigos': (r) => r.json('total') === 40 });

  const body = { query, variables: { filter: { category, q: 'artigo' } } };
  const graphql = api('POST', '/graphql', { body, tags: { name: 'GraphQL' } });
  errors.add(graphql.status !== 200);
  if (graphql.status === 200) {
    check(graphql, { 'GraphQL encontra os 40 artigos': (r) => r.json('data.items.total') === 40 });
  }
}

export function teardown({ admin, category, seller, items }) {
  items.forEach((id) => must('DELETE', `/api/items/${id}`, { token: seller }));
  must('DELETE', `/api/categories/${category}`, { token: admin });
}
