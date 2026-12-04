const config = require('../config');
const logger = require('../config/logger');
const ordersService = require('../services/orders.service');

let timer;

// Corre em todas as réplicas; o UPDATE condicional garante que cada encomenda expira uma só vez.
async function sweep() {
  try {
    const count = await ordersService.expireOverdue();
    if (count > 0) logger.info({ count }, 'encomendas expiradas');
  } catch (err) {
    logger.error({ err: err.message }, 'falha ao expirar encomendas');
  }
}

module.exports = {
  start: () => {
    timer = setInterval(sweep, config.expirationSweepMs);
  },
  stop: () => clearInterval(timer),
};
