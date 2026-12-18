const app = require('./app');
const config = require('./config');
const logger = require('./config/logger');
const db = require('./config/database');
const usersService = require('./services/users.service');
const publisher = require('./messaging/publisher');
const outbox = require('./messaging/outbox');

async function start() {
  await db.init();
  await usersService.ensureAdmin();
  publisher.start();
  outbox.start();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'users-service a escutar');
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, 'a terminar users-service');
    server.close();
    await outbox.stop();
    await publisher.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.fatal({ err }, 'falha ao arrancar users-service');
  process.exit(1);
});
