const path = require('path');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');

const routes = require('./routes');
const requestLogger = require('./middlewares/requestLogger');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();
const openapi = YAML.load(path.join(__dirname, '..', 'docs', 'openapi.yaml'));

app.disable('x-powered-by');
app.use(express.json());
app.use(requestLogger);

app.use('/api/notifications/docs', swaggerUi.serve, swaggerUi.setup(openapi));
app.use(routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
