const express = require('express');
const router = express.Router();
const leadController = require('../controllers/leadController');
const { requireRole } = require('../middleware/authMiddleware');

router.get('/', leadController.getAll);
router.get('/:id', leadController.getById);
router.post('/', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), leadController.create);
router.put('/:id', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), leadController.update);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), leadController.delete);

module.exports = router;
