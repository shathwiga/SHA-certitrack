// CSRF protection for every non-GET request (all forms include a hidden _csrf field,
// and fetch() calls send the token in the X-CSRF-Token header).
//
// The token is kept in its own signed cookie instead of the session store.
// On Vercel the in-memory session store can be lost between requests (cold start),
// which made valid forms fail with "Invalid or missing CSRF token". A signed
// double-submit cookie works even when the session is recreated on another instance.

const crypto = require('node:crypto');
const HttpError = require('../utils/httpError');
const {
  SESSION_SECRET,
  CSRF_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  COOKIE_SECURE,
} = require('../config/config');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function signToken(token) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(token).digest('base64url');
}

function timingSafeEqualText(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));
  if (first.length !== second.length) return false;
  return crypto.timingSafeEqual(first, second);
}

function parseCookies(header) {
  const result = {};
  if (!header) return result;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(value);
    } catch (err) {
      result[name] = value;
    }
  }
  return result;
}

// Returns the raw token when the cookie signature is valid, otherwise null.
function readValidToken(req) {
  const cookieValue = parseCookies(req.headers.cookie)[CSRF_COOKIE_NAME];
  if (!cookieValue) return null;
  const dot = cookieValue.lastIndexOf('.');
  if (dot === -1) return null;
  const token = cookieValue.slice(0, dot);
  const signature = cookieValue.slice(dot + 1);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  if (!timingSafeEqualText(signature, signToken(token))) return null;
  return token;
}

function writeTokenCookie(req, res, token) {
  const secure = COOKIE_SECURE === true || (COOKIE_SECURE === 'auto' && req.secure);
  res.cookie(CSRF_COOKIE_NAME, `${token}.${signToken(token)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  });
}

function csrfProtection(req, res, next) {
  let token = readValidToken(req);
  if (!token) {
    token = generateCsrfToken();
    writeTokenCookie(req, res, token);
  }

  // Every view (including the error page) can render this token.
  res.locals.csrfToken = token;

  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const bodyToken = req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '';
  const headerToken = req.get('x-csrf-token') || '';
  const submitted = bodyToken || headerToken;

  if (!token || !submitted || !timingSafeEqualText(submitted, token)) {
    return next(
      new HttpError(403, 'Invalid or missing CSRF token. Please refresh the page and try again.')
    );
  }

  return next();
}

module.exports = { csrfProtection, generateCsrfToken };
