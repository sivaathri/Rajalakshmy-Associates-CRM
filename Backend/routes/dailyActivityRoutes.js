const express = require('express');
const router = express.Router();
const dailyActivityController = require('../controllers/dailyActivityController');

router.get('/', dailyActivityController.getAll);
router.post('/', dailyActivityController.create);

module.exports = router;
