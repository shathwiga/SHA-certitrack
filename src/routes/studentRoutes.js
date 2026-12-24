// Student pages. Mounted under /student with requireRole('student').

const express = require('express');
const studentController = require('../controllers/studentController');

const router = express.Router();

router.get('/dashboard', studentController.dashboard);
router.get('/requests/new', studentController.newRequestForm);
router.post('/requests', studentController.createRequest);
router.get('/requests/:id/status', studentController.requestStatusJson);
router.get('/requests/:id/slip', studentController.requestSlip);
router.get('/requests/:id', studentController.requestDetail);

module.exports = router;
