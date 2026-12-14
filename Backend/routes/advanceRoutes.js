const express = require('express');
const router = express.Router();
const advanceController = require('../controllers/advanceController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', advanceController.getAll);
router.post('/', advanceController.request);
router.put('/:id/status', requireRole('Admin', 'Manager', 'Ops'), advanceController.updateStatus);
router.patch('/:id/payout', requireRole('Admin', 'Manager', 'Ops'), advanceController.recordPayout);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), advanceController.delete);

module.exports = router;
