const express = require('express');
const multer = require('multer');
const router = express.Router();
const customerController = require('../controllers/customerController');
const { requireRole } = require('../middleware/authMiddleware');
const { validateDocumentPayload } = require('../utils/uploadValidation');

const uploadDoc = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const check = validateDocumentPayload({
      mimeType: file?.mimetype,
      fileName: file?.originalname
    });
    if (!check.ok) {
      const err = new Error(check.message);
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

router.get('/', customerController.getAll);
router.get('/next-id', customerController.getNextId);
router.get('/check-mobile/:mobile', customerController.checkMobile);
router.get('/lookup/:mobile', customerController.lookupMobile);
router.get('/:id/documents/:docId/file', customerController.getDocumentFile);
router.get('/:id', customerController.getById);
router.post('/', requireRole('Admin', 'Manager', 'Ops', 'RM'), customerController.create);
router.put('/:id', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), customerController.update);
router.delete('/:id', requireRole('Admin', 'Ops'), customerController.delete);

// Customer Documents (supports multipart binary file upload or JSON base64)
router.post('/:id/documents', requireRole('Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'), uploadDoc.single('file'), customerController.addDocument);
router.delete('/:id/documents/:docId', requireRole('Admin', 'Ops'), customerController.deleteDocument);

// Customer Services
router.post('/:id/services', requireRole('Admin', 'Manager', 'Ops', 'RM'), customerController.addService);
router.put('/:id/services/:serviceId', requireRole('Admin', 'Ops'), customerController.updateService);
router.delete('/:id/services/:serviceId', requireRole('Admin', 'Ops'), customerController.deleteService);

module.exports = router;
