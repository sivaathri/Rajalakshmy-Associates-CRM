const express = require('express');
const router = express.Router();
const resignationController = require('../controllers/resignationController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', resignationController.getAll);
router.post('/', resignationController.submit);
router.put('/:id/status', requireRole('Admin', 'Manager', 'Ops'), resignationController.updateStatus);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), resignationController.delete);

module.exports = router;
