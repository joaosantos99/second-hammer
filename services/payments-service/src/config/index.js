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
  serviceName: 'payments-service',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: withPassword(process.env.DATABASE_URL || 'postgres://secondhammer:secondhammer@localhost:5432/payments_db', 'db_password'),
  // Um URL por nó do cluster, separados por vírgulas.
  rabbitmqUrls: withPassword(process.env.RABBITMQ_URLS || 'amqp://localhost:5672', 'rabbitmq_password')
    .split(',')
    .map((url) => url.trim()),
  eventsExchange: process.env.EVENTS_EXCHANGE || 'secondhammer.events',
  queueName: 'payments-service.events',
  jwt: {
    secret: readSecret('jwt_secret', process.env.JWT_SECRET || 'dev-secret'),
  },
  // Prazo para pagar uma encomenda após o fecho do leilão (RF15).
  paymentWindowHours: Number(process.env.PAYMENT_WINDOW_HOURS) || 48,
  expirationSweepMs: Number(process.env.EXPIRATION_SWEEP_MS) || 60_000,
  logLevel: process.env.LOG_LEVEL || 'info',
};
