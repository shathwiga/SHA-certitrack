// Login, student registration and logout.

const userService = require('../services/userService');
const { ROLE_HOME } = require('../config/constants');
const { setFlash } = require('../utils/flash');
const HttpError = require('../utils/httpError');
const { generateCsrfToken } = require('../middleware/csrf');
const {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  COOKIE_SECURE,
} = require('../config/config');

// Sets all session cookie flags on a (possibly brand new) session.
// Needed after regenerate(), because the new session starts with a blank cookie object.
function applySessionCookie(req) {
  const secure = COOKIE_SECURE === true || (COOKIE_SECURE === 'auto' && req.secure);
  req.session.cookie.httpOnly = true;
  req.session.cookie.sameSite = 'lax';
  req.session.cookie.secure = secure;
  req.session.cookie.path = '/';
  req.session.cookie.maxAge = SESSION_MAX_AGE_MS;
}

function loginPage(req, res) {
  if (req.user) {
    return res.redirect(ROLE_HOME[req.user.role]);
  }
  return res.render('auth/login', {
    title: 'Login | SHA CertiTrack',
    email: '',
    formError: null,
  });
}

function login(req, res, next) {
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).render('auth/login', {
      title: 'Login | SHA CertiTrack',
      email,
      formError: 'Please enter your email and password.',
    });
  }

  const result = userService.authenticate(email, password);
  if (!result.user) {
    const message =
      result.reason === 'inactive'
        ? 'Your account is disabled. Please contact the admin.'
        : 'Invalid email or password.';
    return res.status(401).render('auth/login', {
      title: 'Login | SHA CertiTrack',
      email,
      formError: message,
    });
  }

  // Create a fresh session after login to prevent session fixation.
  return req.session.regenerate((regenerateErr) => {
    if (regenerateErr) return next(regenerateErr);

    req.session.userId = result.user.id;
    req.session.csrfToken = generateCsrfToken();
    applySessionCookie(req);
    setFlash(req, 'success', `Welcome, ${result.user.name}!`);

    return req.session.save((saveErr) => {
      if (saveErr) return next(saveErr);
      return res.redirect(ROLE_HOME[result.user.role]);
    });
  });
}

function registerPage(req, res) {
  if (req.user) {
    return res.redirect(ROLE_HOME[req.user.role]);
  }
  return res.render('auth/register', {
    title: 'Student Registration | SHA CertiTrack',
    departments: userService.listDepartments(),
    formError: null,
    values: {},
  });
}

function register(req, res, next) {
  const values = {
    name: String(req.body.name || '').trim(),
    email: String(req.body.email || '').trim(),
    rollNo: String(req.body.roll_no || '').trim(),
    departmentId: String(req.body.department_id || ''),
  };

  try {
    userService.registerStudent({
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      confirmPassword: req.body.confirm_password,
      rollNo: req.body.roll_no,
      departmentId: req.body.department_id,
    });

    setFlash(req, 'success', 'Account created successfully. Please login with your new account.');
    return res.redirect('/login');
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) {
      return res.status(400).render('auth/register', {
        title: 'Student Registration | SHA CertiTrack',
        departments: userService.listDepartments(),
        formError: err.message,
        values,
      });
    }
    return next(err);
  }
}

function logout(req, res, next) {
  if (!req.session) {
    return res.redirect('/login');
  }

  return req.session.destroy((err) => {
    if (err) return next(err);

    const secureCookie = COOKIE_SECURE === true || (COOKIE_SECURE === 'auto' && req.secure);
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
    });
    return res.redirect('/login');
  });
}

module.exports = { loginPage, login, registerPage, register, logout };
