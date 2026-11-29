const { Router } = require('express');
const authRoutes = require('./auth.routes');
const usersRoutes = require('./users.routes');

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'users-service' }));
router.use('/api/auth', authRoutes);
router.use('/api/users', usersRoutes);

module.exports = router;
