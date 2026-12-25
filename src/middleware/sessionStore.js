// Cookie-backed express-session store.
//
// The default MemoryStore keeps sessions only in the memory of one server
// process. On Vercel (serverless) the next request can land on a different
// instance, so users were suddenly asked to login again. This store signs the
// small session data (user id + flash message) into an HttpOnly cookie, so the
// login survives cold starts and instance changes without a database session table.

const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const session = require('express-session');
const {
  SESSION_SECRET,
  SESSION_MAX_AGE_MS,
  COOKIE_SECURE,
} = require('../config/config');

const SESSION_DATA_COOKIE_NAME = 'certitrack.session';
const requestContext = new AsyncLocalStorage();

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

function sign(data) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
}

function timingSafeEqualText(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));
  if (first.length !== second.length) return false;
  return crypto.timingSafeEqual(first, second);
}

function isCookieSecure(req) {
  return COOKIE_SECURE === true || (COOKIE_SECURE === 'auto' && Boolean(req && req.secure));
}

function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isCookieSecure(req),
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  };
}

function readSessionPayload(req) {
  const raw = parseCookies(req && req.headers && req.headers.cookie)[SESSION_DATA_COOKIE_NAME];
  if (!raw) return null;

  const dot = raw.lastIndexOf('.');
  if (dot === -1) return null;
  const encoded = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  if (!encoded || !signature || !timingSafeEqualText(signature, sign(encoded))) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload.sid !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Date.now()) return null;
    return payload;
  } catch (err) {
    return null;
  }
}

// Makes the current request available to the store methods, which express-session
// calls with only the session id and data (no req/res arguments).
function sessionStoreContext(req, res, next) {
  requestContext.run({ req, res }, next);
}

class CookieSessionStore extends session.Store {
  get(sid, callback) {
    const context = requestContext.getStore();
    const req = context && context.req;
    const payload = readSessionPayload(req);
    if (!payload || payload.sid !== sid || !payload.data) {
      return callback(null, null);
    }
    return callback(null, payload.data);
  }

  set(sid, sess, callback) {
    const context = requestContext.getStore();
    if (!context || !context.res) {
      return callback(null);
    }

    // Only keep small, safe values in the cookie. The user is reloaded from the
    // database on every request, so role/active changes still apply immediately.
    const data = {};
    if (sess.userId !== undefined) data.userId = sess.userId;
    if (sess.flash !== undefined) data.flash = sess.flash;
    if (sess.cookie) data.cookie = JSON.parse(JSON.stringify(sess.cookie));

    const payload = {
      sid,
      exp: Date.now() + SESSION_MAX_AGE_MS,
      data,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    context.res.cookie(SESSION_DATA_COOKIE_NAME, `${encoded}.${sign(encoded)}`, cookieOptions(context.req));
    return callback(null);
  }

  touch(sid, sess, callback) {
    return this.set(sid, sess, callback);
  }

  destroy(sid, callback) {
    const context = requestContext.getStore();
    if (context && context.res) {
      const options = cookieOptions(context.req);
      delete options.maxAge;
      context.res.clearCookie(SESSION_DATA_COOKIE_NAME, options);
    }
    return callback(null);
  }
}

const cookieSessionStore = new CookieSessionStore();

module.exports = {
  sessionStoreContext,
  cookieSessionStore,
  SESSION_DATA_COOKIE_NAME,
};
