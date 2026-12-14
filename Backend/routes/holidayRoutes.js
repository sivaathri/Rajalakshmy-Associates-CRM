const express = require('express');
const router = express.Router();
const holidayController = require('../controllers/holidayController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', holidayController.getAll);
router.post('/', requireRole('Admin', 'Manager', 'Ops'), holidayController.create);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), holidayController.delete);

module.exports = router;
