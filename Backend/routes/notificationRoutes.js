const express = require('express');
const notificationController = require('../controllers/notificationController');

const router = express.Router();

router.get('/', notificationController.getAll);
router.patch('/read-all', notificationController.markAllAsRead);
router.patch('/reset-read', notificationController.resetRead);
router.patch('/clear-all', notificationController.clearAll);
router.patch('/:id/read', notificationController.markAsRead);

module.exports = router;
