const { Router } = require('express');
const categoriesController = require('../controllers/categories.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

const router = Router();
const adminOnly = [authenticate, requireRole('admin')];

router.get('/', categoriesController.list);
router.get('/:id', categoriesController.getById);
router.post('/', adminOnly, categoriesController.create);
router.put('/:id', adminOnly, categoriesController.update);
router.delete('/:id', adminOnly, categoriesController.remove);

module.exports = router;
