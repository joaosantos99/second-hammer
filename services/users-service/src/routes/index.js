const { Router } = require('express');
const authRoutes = require('./auth.routes');
const usersRoutes = require('./users.routes');
const publisher = require('../messaging/publisher');

const router = Router();

// O estado do broker é apenas informativo: sem RabbitMQ o serviço continua a responder,
// e reiniciá-lo não ajudaria.
router.get('/health', (req, res) =>
  res.json({
    status: 'ok',
    service: 'users-service',
    broker: publisher.isReady() ? 'connected' : 'disconnected',
  }),
);
router.use('/api/auth', authRoutes);
router.use('/api/users', usersRoutes);

module.exports = router;
