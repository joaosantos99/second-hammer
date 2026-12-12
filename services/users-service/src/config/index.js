const fs = require('fs');

// Lê um Docker secret (/run/secrets/<nome>) e, se não existir, usa a variável de ambiente.
function readSecret(name, fallback) {
  const file = `/run/secrets/${name}`;
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  return fallback;
}

module.exports = {
  serviceName: 'users-service',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || 'postgres://secondhammer:secondhammer@localhost:5432/users_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://localhost:5672',
  eventsExchange: process.env.EVENTS_EXCHANGE || 'secondhammer.events',
  jwt: {
    secret: readSecret('jwt_secret', process.env.JWT_SECRET || 'dev-secret'),
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  },
  // Conta de administrador criada no arranque, se ainda não existir.
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@secondhammer.local',
    password: readSecret('admin_password', process.env.ADMIN_PASSWORD),
  },
  logLevel: process.env.LOG_LEVEL || 'info',
};
