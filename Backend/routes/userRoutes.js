const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');

router.get('/', userController.getAll);
router.get('/:id/avatar', userController.getAvatar);
router.put('/:id/avatar', userController.uploadAvatar);
router.post('/:id/avatar', userController.uploadAvatar);
router.get('/:id', userController.getById);
router.post('/', userController.create);
router.put('/:id', userController.update);
router.delete('/:id', userController.delete);

module.exports = router;
