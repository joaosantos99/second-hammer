const db = require('../config/database');

const STATUSES = ['pending', 'paid', 'shipped', 'expired', 'cancelled'];

function toOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    auctionId: row.auction_id,
    itemId: row.item_id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    amount: Number(row.amount),
    status: row.status,
    dueAt: row.due_at,
    paidAt: row.paid_at,
    shippedAt: row.shipped_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ON CONFLICT torna a criação idempotente se o evento auction.closed for entregue duas vezes.
async function createFromAuction({ auctionId, itemId, buyerId, sellerId, amount, dueAt }) {
  const { rows } = await db.query(
    `INSERT INTO orders (auction_id, item_id, buyer_id, seller_id, amount, due_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (auction_id) DO NOTHING
     RETURNING *`,
    [auctionId, itemId, buyerId, sellerId, amount, dueAt],
  );
  return toOrder(rows[0]);
}

async function findById(id) {
  const { rows } = await db.query('SELECT * FROM orders WHERE id = $1', [id]);
  return toOrder(rows[0]);
}

async function listForUser(userId, { role, status, offset, limit }) {
  const column = role === 'seller' ? 'seller_id' : 'buyer_id';
  const params = [userId, limit, offset];
  let where = `${column} = $1`;
  if (status) {
    params.push(status);
    where += ` AND status = $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    params,
  );
  return rows.map(toOrder);
}

// Transição condicional: só altera se o estado atual for o esperado.
async function transition(id, fromStatus, toStatus, extra = {}, client = db) {
  const sets = ['status = $3', 'updated_at = NOW()'];
  if (extra.paidAt) sets.push('paid_at = NOW()');
  if (extra.shippedAt) sets.push('shipped_at = NOW()');
  const { rows } = await client.query(
    `UPDATE orders SET ${sets.join(', ')} WHERE id = $1 AND status = $2 RETURNING *`,
    [id, fromStatus, toStatus],
  );
  return toOrder(rows[0]);
}

async function expireOverdue(client = db) {
  const { rows } = await client.query(
    `UPDATE orders SET status = 'expired', updated_at = NOW()
     WHERE status = 'pending' AND due_at < NOW()
     RETURNING *`,
  );
  return rows.map(toOrder);
}

module.exports = { STATUSES, createFromAuction, findById, listForUser, transition, expireOverdue };
