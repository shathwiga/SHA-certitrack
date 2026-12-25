// Express application setup. server.js starts this app on a port.

const path = require('node:path');
const express = require('express');
const session = require('express-session');

const { initializeDatabase } = require('./db/connection');
const config = require('./config/config');
const { STUCK_DAYS } = config;
const {
  ROLES,
  ROLE_HOME,
  ROLE_LABELS,
  STATUS_LABELS,
  CERTIFICATE_TYPE_LABELS,
  HISTORY_ACTION_LABELS,
} = require('./config/constants');
const HttpError = require('./utils/httpError');
const { loadCurrentUser, requireRole } = require('./middleware/auth');
const { csrfProtection } = require('./middleware/csrf');
const { sessionStoreContext, cookieSessionStore } = require('./middleware/sessionStore');
const { viewLocals } = require('./middleware/viewLocals');

const authRoutes = require('./routes/authRoutes');
const publicRoutes = require('./routes/publicRoutes');
const studentRoutes = require('./routes/studentRoutes');
const staffRoutes = require('./routes/staffRoutes');
const adminRoutes = require('./routes/adminRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

// Create tables/indexes if they do not exist yet.
initializeDatabase();

const app = express();
const ROOT_DIR = config.ROOT_DIR;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
// Cloudflare tunnel (and other proxies) send X-Forwarded-Proto: https.
// Trusting one proxy hop lets req.secure work correctly for session cookies.
app.set('trust proxy', 1);

// Basic security headers for every response.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self)');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self'",
      "connect-src 'self'",
      "media-src 'self' blob:",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
    ].join('; ')
  );
  next();
});

// Our own static files.
app.use(express.static(path.join(ROOT_DIR, 'public')));

// Vendor files are served locally from node_modules, so the demo works offline.
app.use(
  '/vendor/bootstrap',
  express.static(path.join(ROOT_DIR, 'node_modules', 'bootstrap', 'dist'))
);
app.use(
  '/vendor/html5-qrcode',
  express.static(path.join(ROOT_DIR, 'node_modules', 'html5-qrcode'))
);
app.use(
  '/vendor/chart.js',
  express.static(path.join(ROOT_DIR, 'node_modules', 'chart.js', 'dist'))
);

// Small body limit: these forms only send short text fields.
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));

app.use(sessionStoreContext);
app.use(
  session({
    name: config.SESSION_COOKIE_NAME,
    secret: config.SESSION_SECRET,
    store: cookieSessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.COOKIE_SECURE === true,
      maxAge: config.SESSION_MAX_AGE_MS,
      path: '/',
    },
  })
);

// In "auto" mode the session cookie is Secure only when the request came over HTTPS.
// So localhost HTTP works, and the Cloudflare HTTPS tunnel gets a Secure cookie.
app.use((req, res, next) => {
  if (req.session && config.COOKIE_SECURE === 'auto') {
    req.session.cookie.secure = req.secure;
  }
  next();
});

app.use(loadCurrentUser);
app.use(viewLocals);
app.use(csrfProtection);

// Values every EJS view can use.
app.use((req, res, next) => {
  res.locals.roleLabels = ROLE_LABELS;
  res.locals.statusLabels = STATUS_LABELS;
  res.locals.certificateTypeLabels = CERTIFICATE_TYPE_LABELS;
  res.locals.historyActionLabels = HISTORY_ACTION_LABELS;
  res.locals.roleHome = ROLE_HOME;
  res.locals.stuckDays = STUCK_DAYS;
  res.locals.currentYear = new Date().getFullYear();
  next();
});

// Routes
app.use(authRoutes);
app.use(publicRoutes);

app.use('/notifications', notificationRoutes);
app.use('/student', requireRole(ROLES.STUDENT), studentRoutes);
app.use('/mentor', requireRole(ROLES.MENTOR), staffRoutes());
app.use('/hod', requireRole(ROLES.HOD), staffRoutes());
app.use('/ad', requireRole(ROLES.AD), staffRoutes());
app.use('/dean', requireRole(ROLES.DEAN), staffRoutes());
app.use('/admin', requireRole(ROLES.ADMIN), adminRoutes);

// Unknown URL -> 404 through the common error handler.
app.use((req, res, next) => {
  next(new HttpError(404, 'The page you are looking for does not exist.'));
});

// Common error handler: JSON for fetch() calls, friendly page for normal requests.
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const wantsJson = String(req.get('Accept') || '').includes('application/json');

  let status = 500;
  let message = 'Something went wrong on our side. Please try again.';

  if (err instanceof HttpError) {
    status = err.status;
    message = err.message;
  } else if (err && (err.status === 400 || err.status === 413 || err.status === 415)) {
    status = err.status;
    message = status === 413 ? 'Request is too large.' : 'Invalid request data.';
  } else if (err instanceof URIError) {
    status = 400;
    message = 'Invalid request.';
  }

  if (status >= 500) {
    console.error(err);
  }

  if (wantsJson) {
    return res.status(status).json({ error: message });
  }

  // Make sure the error page layout has everything it needs (even for errors
  // thrown before the normal middleware ran, e.g. a too-large request body).
  res.locals.currentUser = res.locals.currentUser || req.user || null;
  res.locals.currentPath = res.locals.currentPath || req.path || '';
  res.locals.roleBase = res.locals.roleBase || '';
  res.locals.unreadCount = res.locals.unreadCount || 0;
  res.locals.csrfToken = res.locals.csrfToken || '';
  res.locals.flash = null;
  res.locals.roleHome = res.locals.roleHome || ROLE_HOME;
  res.locals.roleLabels = res.locals.roleLabels || ROLE_LABELS;
  res.locals.statusLabels = res.locals.statusLabels || STATUS_LABELS;
  res.locals.certificateTypeLabels = res.locals.certificateTypeLabels || CERTIFICATE_TYPE_LABELS;
  res.locals.historyActionLabels = res.locals.historyActionLabels || HISTORY_ACTION_LABELS;
  res.locals.stuckDays = res.locals.stuckDays || STUCK_DAYS;
  res.locals.currentYear = res.locals.currentYear || new Date().getFullYear();

  const headings = {
    400: 'Bad Request',
    403: 'Forbidden',
    404: 'Page Not Found',
    409: 'Conflict',
    413: 'Request Too Large',
    500: 'Something Went Wrong',
  };

  return res.status(status).render('errors/error', {
    title: `${headings[status] || 'Error'} | SHA CertiTrack`,
    status,
    heading: headings[status] || 'Something Went Wrong',
    message,
  });
});

module.exports = app;
