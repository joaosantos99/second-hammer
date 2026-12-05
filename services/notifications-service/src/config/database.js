const mongoose = require('mongoose');
const config = require('./index');
const logger = require('./logger');

async function connect(retries = 10) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await mongoose.connect(config.mongoUrl, { serverSelectionTimeoutMS: 5000 });
      logger.info('ligação ao MongoDB estabelecida');
      return;
    } catch (err) {
      logger.warn({ attempt, err: err.message }, 'MongoDB indisponível, nova tentativa');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  throw new Error('não foi possível ligar ao MongoDB');
}

module.exports = { connect, close: () => mongoose.disconnect() };
