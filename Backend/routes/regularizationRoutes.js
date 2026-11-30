const express = require('express');
const router = express.Router();
const regularizationController = require('../controllers/regularizationController');

router.get('/', regularizationController.getAll);
router.post('/', regularizationController.request);
router.put('/:id/status', regularizationController.updateStatus);
router.delete('/:id', regularizationController.delete);

module.exports = router;
