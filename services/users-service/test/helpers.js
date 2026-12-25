// Prepara o ambiente antes de carregar a aplicação. Os testes apagam as tabelas, por isso só
// correm com uma base de dados indicada de propósito em TEST_DATABASE_URL (ver scripts/test.sh).
if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL não definido; correr com ./scripts/test.sh');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.JWT_SECRET = 'test-secret';
process.env.LOG_LEVEL = 'silent';

const { after, before, beforeEach } = require('node:test');
const jwt = require('jsonwebtoken');
const db = require('../src/config/database');
const app = require('../src/app');

let server;
let baseUrl;

function useApi(tables) {
  before(async () => {
    await db.init();
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  beforeEach(() => db.query(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`));
  after(async () => {
    server.closeAllConnections();
    server.close();
    await db.close();
  });
}

async function api(method, path, { body, token } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function tokenFor(id, role = 'user', secret = 'test-secret') {
  return jwt.sign({ role, name: 'Teste' }, secret, { subject: String(id), expiresIn: '1h' });
}

async function outboxEvents(routingKey) {
  const { rows } = await db.query('SELECT message FROM outbox WHERE routing_key = $1 ORDER BY id', [routingKey]);
  return rows.map((row) => row.message);
}

module.exports = { db, useApi, api, tokenFor, outboxEvents };
