const { Router } = require('express');
const notificationsRoutes = require('./notifications.routes');
const consumer = require('../messaging/consumer');

const router = Router();

// O estado do broker é apenas informativo: sem RabbitMQ o serviço continua a responder,
// e reiniciá-lo não ajudaria.
router.get('/health', (req, res) =>
  res.json({
    status: 'ok',
    service: 'notifications-service',
    broker: consumer.isReady() ? 'connected' : 'disconnected',
  }),
);
router.use('/api/notifications', notificationsRoutes);

module.exports = router;
