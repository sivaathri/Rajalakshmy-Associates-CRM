const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { requireRole, requireSelfOrRole } = require('../middleware/authMiddleware');

router.get('/', userController.getAll);
router.get('/:id/avatar', userController.getAvatar);
router.put('/:id/avatar', requireSelfOrRole('Admin'), userController.uploadAvatar);
router.post('/:id/avatar', requireSelfOrRole('Admin'), userController.uploadAvatar);
router.get('/:id', requireSelfOrRole('Admin', 'Manager', 'Ops'), userController.getById);
router.post('/', requireRole('Admin'), userController.create);
router.put('/:id', requireSelfOrRole('Admin'), userController.update);
router.delete('/:id', requireRole('Admin'), userController.delete);

module.exports = router;
