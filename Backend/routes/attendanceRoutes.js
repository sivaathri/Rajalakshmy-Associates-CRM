const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendanceController');

router.get('/', attendanceController.getAll);
router.get('/employee/:employeeId', attendanceController.getByEmployee);
router.post('/punch-in', attendanceController.punchIn);
router.delete('/:id', attendanceController.delete);

module.exports = router;
