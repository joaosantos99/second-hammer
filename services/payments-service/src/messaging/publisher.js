const amqp = require('amqplib');
const config = require('../config');
const logger = require('../config/logger');

let connection;
let channel;

async function connect(retries = 10) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      connection = await amqp.connect(config.rabbitmqUrl);
      channel = await connection.createConfirmChannel();
      await channel.assertExchange(config.eventsExchange, 'topic', { durable: true });
      connection.on('close', () => logger.warn('ligação ao RabbitMQ fechada'));
      logger.info('ligação ao RabbitMQ estabelecida');
      return;
    } catch (err) {
      logger.warn({ attempt, err: err.message }, 'RabbitMQ indisponível, nova tentativa');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  throw new Error('não foi possível ligar ao RabbitMQ');
}

function publish(routingKey, payload) {
  if (!channel) {
    logger.error({ routingKey }, 'evento descartado: canal RabbitMQ indisponível');
    return;
  }
  const message = {
    type: routingKey,
    occurredAt: new Date().toISOString(),
    source: config.serviceName,
    data: payload,
  };
  channel.publish(config.eventsExchange, routingKey, Buffer.from(JSON.stringify(message)), {
    persistent: true,
    contentType: 'application/json',
  });
  logger.info({ routingKey }, 'evento publicado');
}

async function close() {
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();
  } catch (err) {
    logger.warn({ err: err.message }, 'erro ao fechar ligação ao RabbitMQ');
  }
}

module.exports = { connect, publish, close };
