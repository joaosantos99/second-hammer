const config = require('../config');
const logger = require('../config/logger');
const { maintainConnection } = require('./connection');

const RESEND_MS = 1000;
const MAX_PENDING = 10000;

// Eventos ainda não confirmados pelo broker. Se o RabbitMQ estiver indisponível, ficam
// aqui em memória e são enviados quando a ligação for restabelecida.
const pending = new Map();
let nextId = 0;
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
    for (const event of pending.values()) event.inFlight = false;
    channel = ch;
    flush();
  });
}

function flush() {
  for (const [id, event] of pending) {
    if (!channel) return;
    if (!event.inFlight) send(id, event);
  }
}

function send(id, event) {
  const usedChannel = channel;
  event.inFlight = true;
  try {
    usedChannel.publish(
      config.eventsExchange,
      event.routingKey,
      event.body,
      { persistent: true, contentType: 'application/json' },
      (err) => {
        if (!err) {
          pending.delete(id);
          logger.info({ routingKey: event.routingKey }, 'evento publicado');
          return;
        }
        // Se entretanto houve nova ligação, o evento já foi reenviado por flush().
        if (channel && channel !== usedChannel) return;
        event.inFlight = false;
        setTimeout(flush, RESEND_MS);
      },
    );
  } catch (err) {
    event.inFlight = false;
    logger.warn({ routingKey: event.routingKey, err: err.message }, 'envio adiado até nova ligação');
  }
}

function publish(routingKey, payload) {
  if (pending.size >= MAX_PENDING) {
    logger.error({ routingKey, payload }, 'evento descartado: demasiados eventos por confirmar');
    return;
  }
  const message = {
    type: routingKey,
    occurredAt: new Date().toISOString(),
    source: config.serviceName,
    data: payload,
  };
  nextId += 1;
  pending.set(nextId, { routingKey, body: Buffer.from(JSON.stringify(message)), inFlight: false });
  flush();
}

async function close() {
  const deadline = Date.now() + 5000;
  while (pending.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (pending.size > 0) logger.error({ count: pending.size }, 'eventos perdidos ao terminar');
  if (link) await link.close();
}

module.exports = { start, publish, close, isReady: () => Boolean(link && link.isReady()) };
