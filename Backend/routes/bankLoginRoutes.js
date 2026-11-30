const express = require('express');
const router = express.Router();
const bankLoginController = require('../controllers/bankLoginController');

router.get('/', bankLoginController.getAll);
router.get('/:id', bankLoginController.getById);
router.post('/', bankLoginController.create);
router.put('/:id', bankLoginController.update);
router.delete('/:id', bankLoginController.delete);

module.exports = router;
