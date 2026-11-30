const express = require('express');
const router = express.Router();
const resignationController = require('../controllers/resignationController');

router.get('/', resignationController.getAll);
router.post('/', resignationController.submit);
router.put('/:id/status', resignationController.updateStatus);
router.delete('/:id', resignationController.delete);

module.exports = router;
