const db = require('../config/database');

async function create({ orderId, amount, method, reference }, client = db) {
  const { rows } = await client.query(
    `INSERT INTO payments (order_id, amount, method, reference)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [orderId, amount, method, reference],
  );
  const row = rows[0];
  return {
    id: row.id,
    orderId: row.order_id,
    amount: Number(row.amount),
    method: row.method,
    reference: row.reference,
    createdAt: row.created_at,
  };
}

module.exports = { create };
