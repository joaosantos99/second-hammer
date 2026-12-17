const fs = require('fs');

function readSecret(name, fallback) {
  const file = `/run/secrets/${name}`;
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  return fallback;
}

// Substitui {password} no URL pela palavra-passe guardada no Docker secret.
function withPassword(url, secretName) {
  return url.replaceAll('{password}', encodeURIComponent(readSecret(secretName, 'secondhammer')));
}

module.exports = {
  serviceName: 'notifications-service',
  port: Number(process.env.PORT) || 3000,
  mongoUrl: withPassword(process.env.MONGO_URL || 'mongodb://localhost:27017/notifications_db', 'db_password'),
  // Um URL por nó do cluster, separados por vírgulas.
  rabbitmqUrls: withPassword(process.env.RABBITMQ_URLS || 'amqp://localhost:5672', 'rabbitmq_password')
    .split(',')
    .map((url) => url.trim()),
  eventsExchange: process.env.EVENTS_EXCHANGE || 'secondhammer.events',
  queueName: 'notifications-service.events',
  jwt: {
    secret: readSecret('jwt_secret', process.env.JWT_SECRET || 'dev-secret'),
  },
  logLevel: process.env.LOG_LEVEL || 'info',
};
