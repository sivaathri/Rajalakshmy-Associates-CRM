const express = require('express');
const router = express.Router();
const bankLoginController = require('../controllers/bankLoginController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', bankLoginController.getAll);
router.get('/:id', bankLoginController.getById);
router.post('/', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), bankLoginController.create);
router.put('/:id', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), bankLoginController.update);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), bankLoginController.delete);

module.exports = router;
