const express = require('express');
const multer = require('multer');
const router = express.Router();
const userController = require('../controllers/userController');
const { requireRole, requireSelfOrRole } = require('../middleware/authMiddleware');
const { validateDocumentPayload } = require('../utils/uploadValidation');

const uploadUserDoc = multer({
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

router.get('/', userController.getAll);
router.get('/:id/avatar', userController.getAvatar);
router.put('/:id/avatar', requireSelfOrRole('Admin'), userController.uploadAvatar);
router.post('/:id/avatar', requireSelfOrRole('Admin'), userController.uploadAvatar);
router.get('/:id/documents', requireSelfOrRole('Admin', 'Manager'), userController.getDocuments);
router.post('/:id/documents', requireRole('Admin', 'Manager'), uploadUserDoc.single('file'), userController.uploadDocument);
router.get('/:id/documents/:docId/file', requireSelfOrRole('Admin', 'Manager'), userController.getDocumentFile);
router.delete('/:id/documents/:docId', requireRole('Admin'), userController.deleteDocument);
router.get('/:id', requireSelfOrRole('Admin', 'Manager'), userController.getById);
router.post('/', requireRole('Admin'), userController.create);
router.put('/:id', requireSelfOrRole('Admin'), userController.update);
router.delete('/:id', requireRole('Admin'), userController.delete);

module.exports = router;
