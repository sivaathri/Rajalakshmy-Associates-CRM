const express = require('express');
const router = express.Router();
const databaseController = require('../controllers/databaseController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/new', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), databaseController.getNewDatabase);
router.post('/new', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), databaseController.createNewRecord);
router.get('/old', requireRole('Admin', 'Manager', 'Ops', 'RM'), databaseController.getOldDatabase);
router.post('/old', requireRole('Admin', 'Manager', 'Ops', 'RM'), databaseController.createOldRecord);

module.exports = router;
