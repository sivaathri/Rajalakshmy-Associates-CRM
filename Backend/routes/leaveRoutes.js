const express = require('express');
const router = express.Router();
const leaveController = require('../controllers/leaveController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', leaveController.getAll);
router.post('/', leaveController.apply);
router.put('/:id/status', requireRole('Admin', 'Manager', 'Ops'), leaveController.updateStatus);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), leaveController.delete);

module.exports = router;
