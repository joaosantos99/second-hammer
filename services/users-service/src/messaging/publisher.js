const config = require('../config');
const logger = require('../config/logger');
const { maintainConnection } = require('./connection');

const CONFIRM_TIMEOUT_MS = 5000;

let channel = null;
let link = null;

function start() {
  link = maintainConnection(async (connection) => {
    const ch = await connection.createConfirmChannel();
    ch.on('error', (err) => logger.warn({ err: err.message }, 'erro no canal de publicação'));
    ch.on('close', () => {
      if (channel === ch) channel = null;
      connection.close().catch(() => {});
    });
    await ch.assertExchange(config.eventsExchange, 'topic', { durable: true });
    channel = ch;
  });
}

// Resolve apenas quando o broker confirma que guardou o evento.
function publish(routingKey, message) {
  return new Promise((resolve, reject) => {
    if (!channel) {
      reject(new Error('sem ligação ao RabbitMQ'));
      return;
    }
    const timer = setTimeout(() => reject(new Error('o RabbitMQ não confirmou o evento')), CONFIRM_TIMEOUT_MS);
    channel.publish(
      config.eventsExchange,
      routingKey,
      Buffer.from(JSON.stringify(message)),
      { persistent: true, contentType: 'application/json', messageId: message.id },
      (err) => {
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      },
    );
  });
}

async function close() {
  if (link) await link.close();
}

module.exports = { start, publish, close, isReady: () => Boolean(link && link.isReady()) };
