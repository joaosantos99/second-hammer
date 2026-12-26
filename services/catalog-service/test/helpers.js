// Prepara o ambiente antes de carregar a aplicação. Os testes apagam os dados, por isso só
// correm com uma base de dados indicada de propósito em TEST_MONGO_URL (ver scripts/test.sh).
if (!process.env.TEST_MONGO_URL) {
  throw new Error('TEST_MONGO_URL não definido; correr com ./scripts/test.sh');
}
process.env.MONGO_URL = process.env.TEST_MONGO_URL;
process.env.JWT_SECRET = 'test-secret';
process.env.LOG_LEVEL = 'silent';

const { after, before, beforeEach } = require('node:test');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const db = require('../src/config/database');

let server;
let baseUrl;

function useApi(createApp) {
  before(async () => {
    await db.connect();
    const app = await createApp();
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  beforeEach(() => Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({}))));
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

function tokenFor(id, role = 'user') {
  return jwt.sign({ role, name: 'Teste' }, 'test-secret', { subject: String(id), expiresIn: '1h' });
}

module.exports = { useApi, api, tokenFor };
