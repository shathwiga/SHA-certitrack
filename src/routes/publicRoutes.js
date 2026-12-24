// Public pages: home and QR verification.

const express = require('express');
const publicController = require('../controllers/publicController');

const router = express.Router();

router.get('/', publicController.home);
router.get('/scan', publicController.scanPage);
router.get('/scan/:token', publicController.scanResult);

module.exports = router;
