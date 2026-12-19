const app = require('./app');
const config = require('./config');
const logger = require('./config/logger');
const db = require('./config/database');
const publisher = require('./messaging/publisher');
const outbox = require('./messaging/outbox');
const consumer = require('./messaging/consumer');
const eventHandlers = require('./messaging/handlers');
const expirationJob = require('./jobs/expireOrders');

async function start() {
  await db.init();
  publisher.start();
  outbox.start();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'payments-service a escutar');
  });

  consumer.start(eventHandlers);
  expirationJob.start();

  const shutdown = async (signal) => {
    logger.info({ signal }, 'a terminar payments-service');
    expirationJob.stop();
    server.close();
    await consumer.close();
    await outbox.stop();
    await publisher.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.fatal({ err }, 'falha ao arrancar payments-service');
  process.exit(1);
});
