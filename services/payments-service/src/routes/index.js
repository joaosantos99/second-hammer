const { Router } = require('express');
const ordersRoutes = require('./orders.routes');
const publisher = require('../messaging/publisher');
const consumer = require('../messaging/consumer');

const router = Router();

// O estado do broker é apenas informativo: sem RabbitMQ o serviço continua a responder,
// e reiniciá-lo não ajudaria.
router.get('/health', (req, res) =>
  res.json({
    status: 'ok',
    service: 'payments-service',
    broker: publisher.isReady() && consumer.isReady() ? 'connected' : 'disconnected',
  }),
);
router.use('/api/orders', ordersRoutes);

module.exports = router;
