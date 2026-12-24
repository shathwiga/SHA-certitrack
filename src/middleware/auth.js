// Session user loading and route guards.

const { db } = require('../db/connection');
const { setFlash } = require('../utils/flash');
const HttpError = require('../utils/httpError');

// Loads the logged-in user from the database on every request.
// Keeping only the user id in the session means disabled accounts and role changes
// take effect immediately.
function loadCurrentUser(req, res, next) {
  req.user = null;

  if (req.session && req.session.userId) {
    const row = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.department_id, u.roll_no, u.is_active,
                d.code AS department_code, d.name AS department_name
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.id = ?`
      )
      .get(req.session.userId);

    if (row && row.is_active) {
      req.user = row;
    } else {
      delete req.session.userId;
      if (row && !row.is_active) {
        setFlash(req, 'danger', 'Your account has been disabled. Please contact the admin.');
      }
    }
  }

  next();
}

function requireLogin(req, res, next) {
  if (!req.user) {
    setFlash(req, 'warning', 'Please login to continue.');
    return res.redirect('/login');
  }
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      setFlash(req, 'warning', 'Please login to continue.');
      return res.redirect('/login');
    }
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, 'You do not have permission to open this page.'));
    }
    return next();
  };
}

module.exports = { loadCurrentUser, requireLogin, requireRole };
