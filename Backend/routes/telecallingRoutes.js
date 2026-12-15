const express = require('express');
const router = express.Router();
const telecallingController = require('../controllers/telecallingController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/calls', requireRole('Admin', 'Manager', 'RM'), telecallingController.getAllCalls);
router.post('/calls', requireRole('Admin', 'Manager', 'RM'), telecallingController.logCall);

module.exports = router;
