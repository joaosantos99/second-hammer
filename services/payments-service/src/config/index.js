const fs = require('fs');

function readSecret(name, fallback) {
  const file = `/run/secrets/${name}`;
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  return fallback;
}

module.exports = {
  serviceName: 'payments-service',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || 'postgres://secondhammer:secondhammer@localhost:5432/payments_db',
  // Um URL por nó do cluster, separados por vírgulas.
  rabbitmqUrls: (process.env.RABBITMQ_URLS || 'amqp://localhost:5672').split(',').map((url) => url.trim()),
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
