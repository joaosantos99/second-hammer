const { Router } = require('express');
const ordersRoutes = require('./orders.routes');

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'payments-service' }));
router.use('/api/orders', ordersRoutes);

module.exports = router;
