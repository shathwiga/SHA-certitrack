// Staff pages shared by clerk, HOD and principal.
// Mounted three times: /clerk, /hod and /principal, each behind its own role guard.

const express = require('express');
const staffController = require('../controllers/staffController');

function createStaffRoutes() {
  const router = express.Router();

  // In views, build links with staffBase (for example /clerk/requests/5).
  router.use((req, res, next) => {
    res.locals.staffBase = req.baseUrl;
    res.locals.staffRole = req.user.role;
    next();
  });

  router.get('/dashboard', staffController.dashboard);
  router.get('/scan', staffController.scanPage);
  router.post('/scan', staffController.scanSubmit);
  router.get('/requests/:id', staffController.review);
  router.post('/requests/:id/approve', staffController.approve);
  router.post('/requests/:id/reject', staffController.reject);
  router.post('/requests/:id/collect', staffController.collect);

  return router;
}

module.exports = createStaffRoutes;
