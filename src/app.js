// Express application setup. server.js starts this app on a port.

const path = require('node:path');
const express = require('express');

const { initializeDatabase } = require('./db/connection');
const publicRoutes = require('./routes/publicRoutes');
const {
  ROLE_LABELS,
  STATUS_LABELS,
  CERTIFICATE_TYPE_LABELS,
} = require('./config/constants');

// Create tables/indexes if they do not exist yet.
initializeDatabase();

const app = express();
const ROOT_DIR = path.resolve(__dirname, '..');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');

app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// Our own files: CSS, JS, images.
app.use(express.static(path.join(ROOT_DIR, 'public')));

// Vendor files are served locally from node_modules, so the demo works offline.
app.use(
  '/vendor/bootstrap',
  express.static(path.join(ROOT_DIR, 'node_modules', 'bootstrap', 'dist'))
);

// Values that every EJS view can use directly.
app.use((req, res, next) => {
  res.locals.roleLabels = ROLE_LABELS;
  res.locals.statusLabels = STATUS_LABELS;
  res.locals.certificateTypeLabels = CERTIFICATE_TYPE_LABELS;
  res.locals.currentYear = new Date().getFullYear();
  next();
});

app.use('/', publicRoutes);

// 404 page for unknown URLs.
app.use((req, res) => {
  res.status(404).render('errors/404', { title: 'Page Not Found | CertiTrack' });
});

// Last error handler. Keeps the app from crashing on unexpected errors.
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) {
    return next(err);
  }
  return res.status(500).render('errors/500', {
    title: 'Something Went Wrong | CertiTrack',
  });
});

module.exports = app;
