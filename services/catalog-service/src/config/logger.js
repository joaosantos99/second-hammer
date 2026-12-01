const pino = require('pino');
const config = require('./index');

// Logs estruturados em JSON, sempre com o nome do serviço, para facilitar a agregação.
module.exports = pino({
  level: config.logLevel,
  base: { service: config.serviceName },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: ['req.headers.authorization', 'password', 'passwordHash'],
});
