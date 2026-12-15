const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendanceController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', attendanceController.getAll);
router.get('/employee/:employeeId', attendanceController.getByEmployee);
router.post('/punch-in', attendanceController.punchIn);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), attendanceController.delete);

module.exports = router;
