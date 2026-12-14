const config = require('../config');
const logger = require('../config/logger');
const { maintainConnection } = require('./connection');

// Uma falha a tratar um evento (p. ex. base de dados em failover) é repetida com intervalo.
// Ao fim de DELIVERY_LIMIT tentativas, o evento passa para a fila <serviço>.events.dead.
const REDELIVERY_DELAY_MS = 5000;
const DELIVERY_LIMIT = 20;

let link = null;

/**
 * Consome os eventos indicados numa fila durável própria do serviço, replicada pelos nós
 * do cluster (quorum queue). Se o serviço estiver em baixo, os eventos ficam na fila.
 *
 * @param {Record<string, (data: object, message: object) => Promise<void>>} handlers
 *   mapa routingKey -> função que trata o evento
 */
function start(handlers) {
  link = maintainConnection(async (connection) => {
    const channel = await connection.createChannel();
    // Sem canal não há consumo: fechar a ligação faz com que tudo seja recriado.
    channel.on('error', (err) => logger.warn({ err: err.message }, 'erro no canal de consumo'));
    channel.on('close', () => connection.close().catch(() => {}));

    const deadLetterExchange = `${config.eventsExchange}.dead`;
    const deadLetterQueue = `${config.queueName}.dead`;
    await channel.assertExchange(config.eventsExchange, 'topic', { durable: true });
    await channel.assertExchange(deadLetterExchange, 'direct', { durable: true });
    await channel.assertQueue(deadLetterQueue, { durable: true, arguments: { 'x-queue-type': 'quorum' } });
    await channel.bindQueue(deadLetterQueue, deadLetterExchange, config.queueName);
    await channel.assertQueue(config.queueName, {
      durable: true,
      arguments: {
        'x-queue-type': 'quorum',
        'x-delivery-limit': DELIVERY_LIMIT,
        'x-dead-letter-exchange': deadLetterExchange,
        'x-dead-letter-routing-key': config.queueName,
      },
    });
    for (const routingKey of Object.keys(handlers)) {
      await channel.bindQueue(config.queueName, config.eventsExchange, routingKey);
    }
    await channel.prefetch(10);
    await channel.consume(config.queueName, (msg) => {
      if (!msg) {
        connection.close().catch(() => {});
        return;
      }
      handle(channel, msg, handlers);
    });
    logger.info({ queue: config.queueName, keys: Object.keys(handlers) }, 'a consumir eventos');
  });
}

// Se o canal já tiver fechado, o RabbitMQ volta a entregar o evento noutra ligação.
function settle(action) {
  try {
    action();
  } catch (err) {
    logger.warn({ err: err.message }, 'canal fechado antes de confirmar o evento');
  }
}

async function handle(channel, msg, handlers) {
  const routingKey = msg.fields.routingKey;
  try {
    const message = JSON.parse(msg.content.toString());
    await handlers[routingKey](message.data, message);
  } catch (err) {
    logger.error({ routingKey, err: err.message }, 'falha ao processar evento');
    setTimeout(() => settle(() => channel.nack(msg, false, true)), REDELIVERY_DELAY_MS);
    return;
  }
  settle(() => channel.ack(msg));
  logger.info({ routingKey }, 'evento processado');
}

async function close() {
  if (link) await link.close();
}

module.exports = { start, close, isReady: () => Boolean(link && link.isReady()) };
