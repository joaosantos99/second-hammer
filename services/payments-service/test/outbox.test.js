const { test } = require('node:test');
const assert = require('node:assert/strict');
const { db, useApi } = require('./helpers');
const outbox = require('../src/messaging/outbox');
const publisher = require('../src/messaging/publisher');

useApi(['outbox']);

const pending = async () => (await db.query('SELECT COUNT(*)::int AS total FROM outbox')).rows[0].total;

async function waitFor(condition) {
  const deadline = Date.now() + 3000;
  while (!(await condition())) {
    assert.ok(Date.now() < deadline, 'tempo esgotado');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const enqueue = (...ids) =>
  db.transaction(async (client) => {
    for (const id of ids) await outbox.enqueue(client, 'test.event', { id });
  });

test('envia os eventos por ordem e apaga-os depois de confirmados', async (t) => {
  t.mock.method(publisher, 'isReady', () => true);
  const publish = t.mock.method(publisher, 'publish', async () => {});
  await enqueue(1, 2, 3);

  outbox.wake();
  await waitFor(async () => (await pending()) === 0);

  assert.deepEqual(publish.mock.calls.map((call) => call.arguments[1].data.id), [1, 2, 3]);
});

test('mantém o evento se o broker não confirmar e volta a enviá-lo com o mesmo id', async (t) => {
  t.mock.method(publisher, 'isReady', () => true);
  const publish = t.mock.method(publisher, 'publish', async () => {
    throw new Error('sem confirmação');
  });
  await enqueue(1);

  outbox.wake();
  await waitFor(() => publish.mock.callCount() === 1);
  assert.equal(await pending(), 1);

  publish.mock.mockImplementation(async () => {});
  await waitFor(async () => {
    outbox.wake();
    return (await pending()) === 0;
  });
  const [first, second] = publish.mock.calls.map((call) => call.arguments[1].id);
  assert.equal(first, second);
});

test('um evento de uma transação anulada não é gravado', async () => {
  await assert.rejects(
    db.transaction(async (client) => {
      await outbox.enqueue(client, 'test.event', { id: 1 });
      throw new Error('anular');
    }),
  );
  assert.equal(await pending(), 0);
});
