const { Router } = require('express');
const notificationsRoutes = require('./notifications.routes');

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'notifications-service' }));
router.use('/api/notifications', notificationsRoutes);

module.exports = router;
