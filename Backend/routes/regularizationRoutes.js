const express = require('express');
const router = express.Router();
const regularizationController = require('../controllers/regularizationController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', regularizationController.getAll);
router.post('/', regularizationController.request);
router.put('/:id/status', requireRole('Admin', 'Manager', 'Ops'), regularizationController.updateStatus);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), regularizationController.delete);

module.exports = router;
