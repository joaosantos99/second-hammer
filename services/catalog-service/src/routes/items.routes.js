const { Router } = require('express');
const itemsController = require('../controllers/items.controller');
const { authenticate } = require('../middlewares/auth');

const router = Router();

router.get('/', itemsController.list);
router.get('/:id', itemsController.getById);
router.post('/', authenticate, itemsController.create);
router.put('/:id', authenticate, itemsController.update);
router.delete('/:id', authenticate, itemsController.remove);

module.exports = router;
