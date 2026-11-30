const express = require('express');
const router = express.Router();
const leaveController = require('../controllers/leaveController');

router.get('/', leaveController.getAll);
router.post('/', leaveController.apply);
router.put('/:id/status', leaveController.updateStatus);
router.delete('/:id', leaveController.delete);

module.exports = router;
