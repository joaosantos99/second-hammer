const app = require('./app');
const config = require('./config');
const logger = require('./config/logger');
const db = require('./config/database');
const consumer = require('./messaging/consumer');
const eventHandlers = require('./messaging/handlers');

async function start() {
  await db.connect();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'notifications-service a escutar');
  });

  await consumer.start(eventHandlers);

  const shutdown = async (signal) => {
    logger.info({ signal }, 'a terminar notifications-service');
    server.close();
    await consumer.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.fatal({ err }, 'falha ao arrancar notifications-service');
  process.exit(1);
});
