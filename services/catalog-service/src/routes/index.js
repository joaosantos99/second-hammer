const { Router } = require('express');
const itemsRoutes = require('./items.routes');
const categoriesRoutes = require('./categories.routes');

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'catalog-service' }));
router.use('/api/items', itemsRoutes);
router.use('/api/categories', categoriesRoutes);

module.exports = router;
