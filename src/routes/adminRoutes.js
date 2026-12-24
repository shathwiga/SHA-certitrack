// Admin pages. Mounted under /admin with requireRole('admin').

const express = require('express');
const adminController = require('../controllers/adminController');

const router = express.Router();

router.get('/dashboard', adminController.dashboard);
router.get('/requests.csv', adminController.exportCsv);
router.get('/requests/:id', adminController.requestDetail);

router.get('/staff', adminController.staffList);
router.get('/staff/new', adminController.newStaffForm);
router.post('/staff', adminController.createStaff);
router.get('/staff/:id/edit', adminController.editStaffForm);
router.post('/staff/:id', adminController.updateStaff);
router.post('/staff/:id/toggle', adminController.toggleStaff);

router.post('/reminders/run', adminController.runReminders);
router.post('/demo/backdate', adminController.backdateDemo);

module.exports = router;
