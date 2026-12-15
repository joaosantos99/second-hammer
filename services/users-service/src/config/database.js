const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const config = require('./index');
const logger = require('./logger');

const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  // Durante um failover, falhar depressa em vez de deixar os pedidos pendurados.
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => logger.error({ err }, 'erro inesperado no pool PostgreSQL'));

async function init(retries = 10) {
  const schema = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'init.sql'), 'utf8');
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await pool.query(schema);
      logger.info('ligação ao PostgreSQL estabelecida');
      return;
    } catch (err) {
      logger.warn({ attempt, err: err.message }, 'PostgreSQL indisponível, nova tentativa');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  throw new Error('não foi possível ligar ao PostgreSQL');
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  init,
  close: () => pool.end(),
};
