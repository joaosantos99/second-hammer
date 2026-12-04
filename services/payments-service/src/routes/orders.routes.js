const { Router } = require('express');
const ordersController = require('../controllers/orders.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

const router = Router();

router.use(authenticate);

router.get('/', ordersController.list);
router.get('/:id', ordersController.getById);
router.post('/:id/payments', ordersController.pay);
router.patch('/:id', ordersController.update);
router.delete('/:id', requireRole('admin'), ordersController.cancel);

module.exports = router;
