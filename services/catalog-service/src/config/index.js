const fs = require('fs');

function readSecret(name, fallback) {
  const file = `/run/secrets/${name}`;
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  return fallback;
}

module.exports = {
  serviceName: 'catalog-service',
  port: Number(process.env.PORT) || 3000,
  mongoUrl: process.env.MONGO_URL || 'mongodb://localhost:27017/catalog_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://localhost:5672',
  eventsExchange: process.env.EVENTS_EXCHANGE || 'secondhammer.events',
  queueName: 'catalog-service.events',
  jwt: {
    secret: readSecret('jwt_secret', process.env.JWT_SECRET || 'dev-secret'),
  },
  logLevel: process.env.LOG_LEVEL || 'info',
};
