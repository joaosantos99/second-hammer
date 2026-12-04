const amqp = require('amqplib');
const config = require('../config');
const logger = require('../config/logger');

let connection;
let channel;

/**
 * Liga ao RabbitMQ e consome os eventos indicados numa fila durável própria do serviço.
 * Se o serviço estiver em baixo, os eventos ficam na fila até ele voltar.
 *
 * @param {Record<string, (data: object, message: object) => Promise<void>>} handlers
 *   mapa routingKey -> função que trata o evento
 */
async function start(handlers, retries = 10) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      connection = await amqp.connect(config.rabbitmqUrl);
      channel = await connection.createChannel();
      await channel.assertExchange(config.eventsExchange, 'topic', { durable: true });
      await channel.assertQueue(config.queueName, { durable: true });
      await channel.prefetch(10);

      for (const routingKey of Object.keys(handlers)) {
        await channel.bindQueue(config.queueName, config.eventsExchange, routingKey);
      }

      await channel.consume(config.queueName, (msg) => handle(msg, handlers));
      logger.info({ queue: config.queueName, keys: Object.keys(handlers) }, 'a consumir eventos');
      return;
    } catch (err) {
      logger.warn({ attempt, err: err.message }, 'RabbitMQ indisponível, nova tentativa');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  throw new Error('não foi possível ligar ao RabbitMQ');
}

async function handle(msg, handlers) {
  if (!msg) return;
  const routingKey = msg.fields.routingKey;
  try {
    const message = JSON.parse(msg.content.toString());
    await handlers[routingKey](message.data, message);
    channel.ack(msg);
    logger.info({ routingKey }, 'evento processado');
  } catch (err) {
    // Volta a pôr na fila apenas uma vez; à segunda falha o evento é descartado e registado.
    const requeue = !msg.fields.redelivered;
    channel.nack(msg, false, requeue);
    logger.error({ routingKey, err: err.message, requeue }, 'falha ao processar evento');
  }
}

async function close() {
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();
  } catch (err) {
    logger.warn({ err: err.message }, 'erro ao fechar ligação ao RabbitMQ');
  }
}

module.exports = { start, close };
