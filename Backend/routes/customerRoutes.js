const express = require('express');
const multer = require('multer');
const router = express.Router();
const customerController = require('../controllers/customerController');
const { requireRole } = require('../middleware/authMiddleware');

const uploadDoc = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }
});

router.get('/', customerController.getAll);
router.get('/next-id', customerController.getNextId);
router.get('/check-mobile/:mobile', customerController.checkMobile);
router.get('/lookup/:mobile', customerController.lookupMobile);
router.get('/:id/documents/:docId/file', customerController.getDocumentFile);
router.get('/:id', customerController.getById);
router.post('/', customerController.create);
router.put('/:id', customerController.update);
router.delete('/:id', requireRole('Admin', 'Manager', 'Ops'), customerController.delete);

// Customer Documents (supports multipart binary file upload or JSON base64)
router.post('/:id/documents', uploadDoc.single('file'), customerController.addDocument);
router.delete('/:id/documents/:docId', requireRole('Admin', 'Manager', 'Ops'), customerController.deleteDocument);

// Customer Services
router.post('/:id/services', customerController.addService);
router.put('/:id/services/:serviceId', requireRole('Admin', 'Manager', 'Ops'), customerController.updateService);
router.delete('/:id/services/:serviceId', requireRole('Admin', 'Manager', 'Ops'), customerController.deleteService);

module.exports = router;
