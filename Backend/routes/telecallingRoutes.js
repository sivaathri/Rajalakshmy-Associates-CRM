const express = require('express');
const router = express.Router();
const telecallingController = require('../controllers/telecallingController');

router.get('/calls', telecallingController.getAllCalls);
router.post('/calls', telecallingController.logCall);

module.exports = router;
