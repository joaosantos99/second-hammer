// Licitações simultâneas: cada utilizador lê o preço atual e licita logo a seguir.
//   AUCTIONS=1   todos disputam o mesmo leilão (a linha do leilão é bloqueada em cada licitação)
//   AUCTIONS=20  a carga é repartida por vários leilões
// No fim confirma que nenhuma licitação se perdeu e que o catálogo acompanhou os eventos.
import { sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { api, check, createItems, must, newUser, options as build } from './lib.js';

const errors = new Rate('erros');
const accepted = new Counter('licitacoes_aceites');
const refused = new Counter('licitacoes_recusadas');
// Soma 1 por cada resposta 201 e subtrai as licitações guardadas: tem de acabar em zero.
const missing = new Counter('licitacoes_em_falta');
const catchUp = new Trend('atraso_dos_eventos', true);

export const options = build({
  erros: ['rate<0.01'],
  licitacoes_em_falta: ['count==0'],
  // As recusas são muito mais rápidas: sem as separar, esconderiam o tempo das licitações aceites.
  'http_req_duration{name:licitar,status:201}': ['p(95)<1000'],
  'http_req_duration{name:ler}': ['p(95)<500'],
});

const BIDDERS = 20;
const INCREMENT = 1;

export function setup() {
  const run = Date.now();
  const { seller, items } = createItems(run, Number(__ENV.AUCTIONS || 1));
  const endsAt = new Date(run + 60 * 60 * 1000).toISOString();
  const auctions = items.map((itemId) => {
    const body = { itemId, startingPrice: 1, minIncrement: INCREMENT, endsAt };
    return { id: must('POST', '/api/auctions', { token: seller, body }).id, itemId };
  });
  const bidders = [];
  for (let i = 0; i < BIDDERS; i += 1) bidders.push(newUser(run, `licitador${i}`));
  return { auctions, bidders };
}

export default function bid({ auctions, bidders }) {
  const { id } = auctions[Math.floor(Math.random() * auctions.length)];
  const token = bidders[__VU % bidders.length];

  const auction = api('GET', `/api/auctions/${id}`, { tags: { name: 'ler' } });
  errors.add(auction.status !== 200);
  if (auction.status !== 200) return;

  const amount = auction.json('currentPrice') + INCREMENT;
  const res = api('POST', `/api/auctions/${id}/bids`, { token, body: { amount }, tags: { name: 'licitar' } });
  // 400 e 409 são respostas corretas: outra pessoa licitou primeiro, ou já tem a licitação mais alta.
  errors.add(![201, 400, 409].includes(res.status));
  if (res.status === 201) {
    accepted.add(1);
    missing.add(1);
  } else if (res.status === 400 || res.status === 409) {
    refused.add(1);
  }
}

function allBids(id) {
  const bids = [];
  for (let page = 1; ; page += 1) {
    const batch = must('GET', `/api/auctions/${id}/bids?limit=100&page=${page}`);
    bids.push(...(batch.data || batch));
    if ((batch.data || batch).length < 100) return bids;
  }
}

export function teardown({ auctions }) {
  const finished = Date.now();
  const totals = auctions.map(({ id }) => must('GET', `/api/auctions/${id}`));

  // O catálogo recebe as licitações por eventos: mede quanto tempo demora a ficar igual.
  let pending = auctions.map(({ itemId }, i) => ({ itemId, bidCount: totals[i].bidCount }));
  while (pending.length > 0 && Date.now() - finished < 45000) {
    pending = pending.filter(({ itemId, bidCount }) => must('GET', `/api/items/${itemId}`).auction.bidCount !== bidCount);
    if (pending.length > 0) sleep(0.2);
  }
  catchUp.add(Date.now() - finished);
  check(pending, { 'o catálogo recebeu todas as licitações': (p) => p.length === 0 });

  totals.forEach((auction) => {
    const bids = allBids(auction.id);
    missing.add(-bids.length);
    check(bids, {
      'o contador é igual às licitações guardadas': (b) => b.length === auction.bidCount,
      'o preço é a licitação mais alta': (b) => b.length === 0 || b[0].amount === auction.currentPrice,
      'cada licitação respeita o incremento': (b) => b.every((x, i) => i === 0 || b[i - 1].amount - x.amount >= INCREMENT),
    });
  });
}
