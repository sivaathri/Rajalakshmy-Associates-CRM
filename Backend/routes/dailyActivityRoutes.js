const express = require('express');
const router = express.Router();
const dailyActivityController = require('../controllers/dailyActivityController');

router.get('/', dailyActivityController.getAll);
router.post('/check-bulk-duplicates', dailyActivityController.checkBulkDuplicates);
router.post('/bulk', dailyActivityController.createBulk);
router.post('/', dailyActivityController.create);

module.exports = router;
