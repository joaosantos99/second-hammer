const { ApolloServer } = require('@apollo/server');
const { ApolloServerPluginLandingPageLocalDefault } = require('@apollo/server/plugin/landingPage/default');
const { expressMiddleware } = require('@apollo/server/express4');

const buildApp = require('./app');
const config = require('./config');
const logger = require('./config/logger');
const db = require('./config/database');
const consumer = require('./messaging/consumer');
const eventHandlers = require('./messaging/handlers');
const typeDefs = require('./graphql/schema');
const resolvers = require('./graphql/resolvers');

async function start() {
  await db.connect();

  const apollo = new ApolloServer({
    typeDefs,
    resolvers,
    // Com NODE_ENV=production o Apollo desativa ambos; a Sandbox faz parte da documentação da API.
    introspection: true,
    plugins: [ApolloServerPluginLandingPageLocalDefault()],
  });
  await apollo.start();

  const app = buildApp({ graphql: expressMiddleware(apollo) });
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'catalog-service a escutar');
  });

  await consumer.start(eventHandlers);

  const shutdown = async (signal) => {
    logger.info({ signal }, 'a terminar catalog-service');
    server.close();
    await apollo.stop();
    await consumer.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.fatal({ err }, 'falha ao arrancar catalog-service');
  process.exit(1);
});
