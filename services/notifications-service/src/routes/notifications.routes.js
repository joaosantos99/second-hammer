const { Router } = require('express');
const controller = require('../controllers/notifications.controller');
const { authenticate } = require('../middlewares/auth');

const router = Router();

router.use(authenticate);

router.get('/', controller.list);
// Rotas fixas antes de /:id para não serem tratadas como id.
router.patch('/read-all', controller.markAllRead);
router.get('/preferences', controller.getPreferences);
router.put('/preferences', controller.updatePreferences);
router.patch('/:id', controller.markRead);
router.delete('/:id', controller.remove);

module.exports = router;
