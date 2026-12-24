// Notifications (any logged-in user). Mounted under /notifications.

const express = require('express');
const notificationController = require('../controllers/notificationController');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.use(requireLogin);
router.get('/', notificationController.list);
router.post('/read-all', notificationController.readAll);
router.post('/:id/read', notificationController.markRead);

module.exports = router;
