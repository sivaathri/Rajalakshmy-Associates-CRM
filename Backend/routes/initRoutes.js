const express = require('express');
const router = express.Router();
const initController = require('../controllers/initController');

router.get('/', initController.getInitialState);

module.exports = router;
