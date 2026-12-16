const express = require('express');
const router = express.Router();
const dailyActivityController = require('../controllers/dailyActivityController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', requireRole('Admin', 'Manager', 'Sales Manager'), dailyActivityController.getAll);
router.post('/check-bulk-duplicates', requireRole('Admin', 'Manager', 'Sales Manager'), dailyActivityController.checkBulkDuplicates);
router.post('/bulk', requireRole('Admin', 'Manager', 'Sales Manager'), dailyActivityController.createBulk);
router.post('/', requireRole('Admin', 'Manager', 'Sales Manager'), dailyActivityController.create);

module.exports = router;
