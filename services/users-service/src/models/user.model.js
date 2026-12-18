const db = require('../config/database');

const PUBLIC_COLUMNS = 'id, name, email, role, status, created_at, updated_at';

const COLUMN_MAP = {
  name: 'name',
  passwordHash: 'password_hash',
  status: 'status',
  role: 'role',
};

function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.password_hash && { passwordHash: row.password_hash }),
  };
}

async function create({ name, email, passwordHash }, client = db) {
  const { rows } = await client.query(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING ${PUBLIC_COLUMNS}`,
    [name, email.toLowerCase(), passwordHash],
  );
  return toUser(rows[0]);
}

// ON CONFLICT permite que várias réplicas arranquem ao mesmo tempo sem duplicar a conta.
async function createAdminIfMissing({ name, email, passwordHash }) {
  const { rows } = await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING RETURNING ${PUBLIC_COLUMNS}`,
    [name, email.toLowerCase(), passwordHash],
  );
  return toUser(rows[0]);
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return toUser(rows[0]);
}

async function findByEmail(email, { withPassword = false } = {}) {
  const columns = withPassword ? `${PUBLIC_COLUMNS}, password_hash` : PUBLIC_COLUMNS;
  const { rows } = await db.query(`SELECT ${columns} FROM users WHERE email = $1`, [
    email.toLowerCase(),
  ]);
  return toUser(rows[0]);
}

async function update(id, changes) {
  const entries = Object.entries(changes).filter(([key]) => COLUMN_MAP[key]);
  if (entries.length === 0) return findById(id);

  const sets = entries.map(([key], i) => `${COLUMN_MAP[key]} = $${i + 2}`);
  const values = entries.map(([, value]) => value);

  const { rows } = await db.query(
    `UPDATE users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [id, ...values],
  );
  return toUser(rows[0]);
}

async function remove(id) {
  const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
  return rowCount > 0;
}

async function list({ offset, limit }) {
  const [{ rows }, count] = await Promise.all([
    db.query(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY id LIMIT $1 OFFSET $2`, [limit, offset]),
    db.query('SELECT COUNT(*)::int AS total FROM users'),
  ]);
  return { rows: rows.map(toUser), total: count.rows[0].total };
}

module.exports = { create, createAdminIfMissing, findById, findByEmail, update, remove, list };
