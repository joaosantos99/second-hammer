const path = require('path');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const routes = require('./routes');
const requestLogger = require('./middlewares/requestLogger');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const openapi = YAML.load(path.join(__dirname, '..', 'docs', 'openapi.yaml'));

function buildApp({ graphql }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());
  app.use(requestLogger);

  app.use('/api/catalog/docs', swaggerUi.serve, swaggerUi.setup(openapi));
  app.use('/graphql', graphql);
  app.use(routes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = buildApp;
