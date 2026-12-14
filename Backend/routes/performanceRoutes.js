const express = require('express');
const router = express.Router();
const performanceController = require('../controllers/performanceController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', performanceController.getAll);
router.post('/', performanceController.create);
router.put('/:id/status', requireRole('Admin', 'Manager', 'Ops'), performanceController.updateStatus);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), performanceController.delete);

module.exports = router;
