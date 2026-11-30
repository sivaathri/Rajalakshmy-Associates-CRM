const express = require('express');
const router = express.Router();
const holidayController = require('../controllers/holidayController');

router.get('/', holidayController.getAll);
router.post('/', holidayController.create);
router.delete('/:id', holidayController.delete);

module.exports = router;
