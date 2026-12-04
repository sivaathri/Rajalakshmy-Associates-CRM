const express = require('express');
const router = express.Router();
const advanceController = require('../controllers/advanceController');

router.get('/', advanceController.getAll);
router.post('/', advanceController.request);
router.put('/:id/status', advanceController.updateStatus);
router.patch('/:id/payout', advanceController.recordPayout);
router.delete('/:id', advanceController.delete);

module.exports = router;
