const { test } = require('node:test');
const assert = require('node:assert/strict');
const { db, useApi, api, tokenFor, outboxEvents } = require('./helpers');

useApi(['users', 'outbox']);

const ana = { name: 'Ana', email: 'ana@example.com', password: 'password123' };

async function registerAndLogin(user = ana) {
  const { body: created } = await api('POST', '/api/auth/register', { body: user });
  const { body: session } = await api('POST', '/api/auth/login', { body: user });
  return { id: created.id, token: session.token };
}

test('regista a conta, sem devolver a palavra-passe, e grava o evento', async () => {
  const { status, body } = await api('POST', '/api/auth/register', { body: ana });

  assert.equal(status, 201);
  assert.equal(body.role, 'user');
  assert.ok(!JSON.stringify(body).toLowerCase().includes('password'));
  const events = await outboxEvents('user.registered');
  assert.deepEqual(events.map((e) => e.data), [{ userId: body.id, name: 'Ana', email: ana.email }]);
});

test('o registo público não permite escolher o papel de administrador', async () => {
  const { body } = await api('POST', '/api/auth/register', { body: { ...ana, role: 'admin' } });
  assert.equal(body.role, 'user');
});

test('registos simultâneos com o mesmo email criam uma só conta', async () => {
  const results = await Promise.all(
    Array.from({ length: 8 }, () => api('POST', '/api/auth/register', { body: ana })),
  );
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, ...Array(7).fill(409)]);
  assert.equal((await outboxEvents('user.registered')).length, 1);
});

test('recusa dados de registo inválidos', async (t) => {
  const cases = {
    'sem nome': { ...ana, name: undefined },
    'nome demasiado longo': { ...ana, name: 'a'.repeat(121) },
    'email inválido': { ...ana, email: 'ana' },
    'email que não é texto': { ...ana, email: { $gt: '' } },
    'palavra-passe curta': { ...ana, password: '1234567' },
    'palavra-passe que não é texto': { ...ana, password: 12345678 },
  };
  for (const [name, body] of Object.entries(cases)) {
    await t.test(name, async () => {
      assert.equal((await api('POST', '/api/auth/register', { body })).status, 400);
    });
  }
});

test('login: aceita o email com maiúsculas e recusa credenciais erradas', async () => {
  await api('POST', '/api/auth/register', { body: ana });
  const login = (body) => api('POST', '/api/auth/login', { body: { ...ana, ...body } });

  assert.equal((await login({ email: 'ANA@example.com' })).status, 200);
  assert.equal((await login({ password: 'outra-password' })).status, 401);
  assert.equal((await login({ email: 'ninguem@example.com' })).status, 401);
});

test('recusa pedidos sem token, com token inválido ou assinado com outra chave', async () => {
  const { id } = await registerAndLogin();
  for (const token of [undefined, 'abc', tokenFor(id, 'user', 'outra-chave')]) {
    assert.equal((await api('GET', '/api/users/me', { token })).status, 401);
  }
});

test('uma conta suspensa não entra nem usa o token que já tinha', async () => {
  const { id, token } = await registerAndLogin();
  const admin = await registerAndLogin({ ...ana, email: 'admin@example.com' });
  await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
  const adminToken = tokenFor(admin.id, 'admin');
  const setStatus = (status) => api('PATCH', `/api/users/${id}/status`, { token: adminToken, body: { status } });

  assert.equal((await setStatus('suspended')).status, 200);
  assert.equal((await api('PUT', '/api/users/me', { token, body: { name: 'X' } })).status, 403);
  assert.equal((await api('POST', '/api/auth/login', { body: ana })).status, 403);

  await setStatus('active');
  assert.equal((await api('GET', '/api/users/me', { token })).status, 200);
});

test('depois de eliminar a conta, o token deixa de servir', async () => {
  const { token } = await registerAndLogin();
  assert.equal((await api('DELETE', '/api/users/me', { token })).status, 204);
  assert.equal((await api('GET', '/api/users/me', { token })).status, 401);
});

test('só o administrador lista utilizadores; o perfil público não mostra o email', async () => {
  const { id, token } = await registerAndLogin();
  assert.equal((await api('GET', '/api/users', { token })).status, 403);
  const { body } = await api('GET', `/api/users/${id}`);
  assert.deepEqual(Object.keys(body).sort(), ['createdAt', 'id', 'name']);
  assert.equal((await api('GET', '/api/users/99999999999')).status, 400);
});
