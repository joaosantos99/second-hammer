const { Router } = require('express');
const usersController = require('../controllers/users.controller');
const { authenticate, requireRole } = require('../middlewares/auth');
const requireActiveAccount = require('../middlewares/activeAccount');

const router = Router();
const activeUser = [authenticate, requireActiveAccount];

router.get('/me', activeUser, usersController.getMe);
router.put('/me', activeUser, usersController.updateMe);
router.delete('/me', activeUser, usersController.deleteMe);

router.get('/', activeUser, requireRole('admin'), usersController.list);
router.get('/:id', usersController.getPublicProfile);
router.patch('/:id/status', activeUser, requireRole('admin'), usersController.updateStatus);

module.exports = router;
