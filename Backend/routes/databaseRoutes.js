const express = require('express');
const router = express.Router();
const databaseController = require('../controllers/databaseController');

router.get('/new', databaseController.getNewDatabase);
router.post('/new', databaseController.createNewRecord);
router.get('/old', databaseController.getOldDatabase);
router.post('/old', databaseController.createOldRecord);

module.exports = router;
