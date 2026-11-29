const { Router } = require('express');
const usersController = require('../controllers/users.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

const router = Router();

router.get('/me', authenticate, usersController.getMe);
router.put('/me', authenticate, usersController.updateMe);
router.delete('/me', authenticate, usersController.deleteMe);

router.get('/', authenticate, requireRole('admin'), usersController.list);
router.get('/:id', usersController.getPublicProfile);
router.patch('/:id/status', authenticate, requireRole('admin'), usersController.updateStatus);

module.exports = router;
