// CSRF protection for every non-GET request (all forms include a hidden _csrf field,
// and fetch() calls send the token in the X-CSRF-Token header).

const crypto = require('node:crypto');
const HttpError = require('../utils/httpError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function safeEqual(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));
  if (first.length !== second.length) return false;
  return crypto.timingSafeEqual(first, second);
}

function csrfProtection(req, res, next) {
  if (!req.session) {
    return next(new Error('Session middleware must run before CSRF protection.'));
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = generateCsrfToken();
  }

  // Every view (including the error page) can render this token.
  res.locals.csrfToken = req.session.csrfToken;

  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const bodyToken = req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '';
  const headerToken = req.get('x-csrf-token') || '';
  const token = bodyToken || headerToken;

  if (!token || !safeEqual(token, req.session.csrfToken)) {
    return next(
      new HttpError(403, 'Invalid or missing CSRF token. Please refresh the page and try again.')
    );
  }

  return next();
}

module.exports = { csrfProtection, generateCsrfToken };
