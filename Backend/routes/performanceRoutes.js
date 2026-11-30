const express = require('express');
const router = express.Router();
const performanceController = require('../controllers/performanceController');

router.get('/', performanceController.getAll);
router.post('/', performanceController.create);
router.put('/:id/status', performanceController.updateStatus);
router.delete('/:id', performanceController.delete);

module.exports = router;
