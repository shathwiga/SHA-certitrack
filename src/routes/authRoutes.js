// Login, student registration and logout routes.

const express = require('express');
const authController = require('../controllers/authController');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/login', authController.loginPage);
router.post('/login', authController.login);
router.get('/register', authController.registerPage);
router.post('/register', authController.register);
router.post('/logout', requireLogin, authController.logout);

module.exports = router;
