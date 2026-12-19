const crypto = require('crypto');
const config = require('../config');
const logger = require('../config/logger');
const outboxModel = require('../models/outbox.model');
const publisher = require('./publisher');

// Padrão outbox: o evento é gravado na mesma transação que os dados e enviado depois. Se o
// serviço ou o RabbitMQ falharem entretanto, o evento continua na tabela até ser confirmado.
const POLL_MS = 1000;
const BATCH_SIZE = 100;

let timer = null;
let running = null;
let stopped = false;

function enqueue(client, routingKey, data) {
  const message = {
    id: crypto.randomUUID(),
    type: routingKey,
    occurredAt: new Date().toISOString(),
    source: config.serviceName,
    data,
  };
  return outboxModel.add({ routingKey, message }, client);
}

async function relayBatch() {
  return outboxModel.transaction(async (client) => {
    if (!(await outboxModel.tryLock(client))) return 0;
    const events = await outboxModel.nextBatch(BATCH_SIZE, client);
    if (events.length === 0) return 0;
    await Promise.all(events.map((event) => publisher.publish(event.routingKey, event.message)));
    await outboxModel.remove(events.map((event) => event.id), client);
    for (const event of events) {
      logger.info({ routingKey: event.routingKey, eventId: event.message.id }, 'evento publicado');
    }
    return events.length;
  });
}

async function relay() {
  try {
    while (!stopped && publisher.isReady() && (await relayBatch()) === BATCH_SIZE);
  } catch (err) {
    logger.warn({ err: err.message }, 'envio de eventos adiado');
  }
}

function run() {
  if (stopped || running) return;
  running = relay().finally(() => {
    running = null;
  });
}

module.exports = {
  enqueue,
  // Chamado depois do commit, para enviar sem esperar pelo próximo ciclo.
  wake: run,
  start: () => {
    timer = setInterval(run, POLL_MS);
  },
  stop: async () => {
    stopped = true;
    clearInterval(timer);
    await running;
  },
};
