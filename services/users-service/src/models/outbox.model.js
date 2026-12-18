const db = require('../config/database');

const RELAY_LOCK = 1;

async function add({ routingKey, message }, client) {
  await client.query('INSERT INTO outbox (routing_key, message) VALUES ($1, $2)', [routingKey, message]);
}

// Só uma réplica envia de cada vez, para manter a ordem dos eventos.
async function tryLock(client) {
  const { rows } = await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [RELAY_LOCK]);
  return rows[0].locked;
}

async function nextBatch(limit, client) {
  const { rows } = await client.query('SELECT id, routing_key, message FROM outbox ORDER BY id LIMIT $1', [limit]);
  return rows.map((row) => ({ id: row.id, routingKey: row.routing_key, message: row.message }));
}

async function remove(ids, client) {
  await client.query('DELETE FROM outbox WHERE id = ANY($1::bigint[])', [ids]);
}

module.exports = { add, tryLock, nextBatch, remove, transaction: db.transaction };
