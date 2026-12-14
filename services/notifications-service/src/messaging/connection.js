const amqp = require('amqplib');
const config = require('../config');
const logger = require('../config/logger');

const RETRY_MS = 3000;

function withHeartbeat(url) {
  const parsed = new URL(url);
  parsed.searchParams.set('heartbeat', '10');
  return parsed.toString();
}

/**
 * Mantém uma ligação ao cluster RabbitMQ. Se a ligação cair, tenta o nó seguinte da
 * lista até conseguir, e volta a chamar `setup` para recriar canais e consumidores.
 *
 * @param {(connection: object) => Promise<void>} setup
 */
function maintainConnection(setup) {
  const urls = config.rabbitmqUrls;
  // Começar num nó aleatório distribui as réplicas do serviço pelos nós do cluster.
  let next = Math.floor(Math.random() * urls.length);
  let current = null;
  let ready = false;
  let timer = null;
  let stopped = false;

  function retry() {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      open();
    }, RETRY_MS);
  }

  async function open() {
    const url = urls[next % urls.length];
    next += 1;
    const node = new URL(url).hostname;
    let connection;
    try {
      connection = await amqp.connect(withHeartbeat(url), { timeout: 5000 });
      current = connection;
      connection.on('error', (err) => logger.warn({ node, err: err.message }, 'erro na ligação ao RabbitMQ'));
      connection.on('close', () => {
        if (current !== connection) return;
        current = null;
        ready = false;
        if (!stopped) logger.warn({ node }, 'ligação ao RabbitMQ perdida, a religar');
        retry();
      });
      await setup(connection);
      if (current !== connection) return;
      ready = true;
      logger.info({ node }, 'ligação ao RabbitMQ estabelecida');
    } catch (err) {
      logger.warn({ node, err: err.message }, 'RabbitMQ indisponível, nova tentativa');
      if (connection) {
        if (current === connection) current = null;
        await connection.close().catch(() => {});
      }
      retry();
    }
  }

  open();

  return {
    isReady: () => ready,
    close: async () => {
      stopped = true;
      clearTimeout(timer);
      if (current) await current.close().catch(() => {});
    },
  };
}

module.exports = { maintainConnection };
