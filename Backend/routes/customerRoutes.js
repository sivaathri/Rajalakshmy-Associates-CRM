const express = require('express');
const router = express.Router();
const customerController = require('../controllers/customerController');

router.get('/', customerController.getAll);
router.get('/next-id', customerController.getNextId);
router.get('/check-mobile/:mobile', customerController.checkMobile);
router.get('/lookup/:mobile', customerController.lookupMobile);
router.get('/:id', customerController.getById);
router.post('/', customerController.create);
router.put('/:id', customerController.update);
router.delete('/:id', customerController.delete);

// Customer Documents
router.post('/:id/documents', customerController.addDocument);
router.delete('/:id/documents/:docId', customerController.deleteDocument);

// Customer Services
router.post('/:id/services', customerController.addService);

module.exports = router;
