const { Router } = require('express');
const itemsRoutes = require('./items.routes');
const categoriesRoutes = require('./categories.routes');
const consumer = require('../messaging/consumer');

const router = Router();

// O estado do broker é apenas informativo: sem RabbitMQ o serviço continua a responder,
// e reiniciá-lo não ajudaria.
router.get('/health', (req, res) =>
  res.json({
    status: 'ok',
    service: 'catalog-service',
    broker: consumer.isReady() ? 'connected' : 'disconnected',
  }),
);
router.use('/api/items', itemsRoutes);
router.use('/api/categories', categoriesRoutes);

module.exports = router;
