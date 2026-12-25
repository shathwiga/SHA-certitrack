// Environment based settings. Read once when the app starts.

const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const NODE_ENV = process.env.NODE_ENV || 'development';
const PORT = Number(process.env.PORT) || 3000;

// Base address printed inside every QR code. No trailing slash.
// On Vercel (without PUBLIC_URL set), use the deployment's own HTTPS domain.
const VERCEL_DOMAIN = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
const DEFAULT_PUBLIC_URL = VERCEL_DOMAIN
  ? `https://${VERCEL_DOMAIN.replace(/^https?:\/\//, '')}`
  : 'http://localhost:3000';
const PUBLIC_URL = (process.env.PUBLIC_URL || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');

const SESSION_SECRET = process.env.SESSION_SECRET || 'certitrack-dev-secret-change-me';
const IS_DEFAULT_SESSION_SECRET = !process.env.SESSION_SECRET;

// "auto" = Secure cookie only when the request arrived over HTTPS (works for
// localhost HTTP and for the HTTPS Cloudflare tunnel without changing config).
// "true" = always Secure. "false" = never Secure.
const cookieSecureRaw = String(process.env.COOKIE_SECURE || 'auto').toLowerCase();
let COOKIE_SECURE = 'auto';
if (cookieSecureRaw === 'true') COOKIE_SECURE = true;
if (cookieSecureRaw === 'false') COOKIE_SECURE = false;

const SESSION_COOKIE_NAME = 'certitrack.sid';
const CSRF_COOKIE_NAME = 'certitrack.csrf';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours

const STUCK_DAYS = Number(process.env.STUCK_DAYS) > 0 ? Number(process.env.STUCK_DAYS) : 3;
const REMINDER_CRON = process.env.REMINDER_CRON || '0 * * * *';

const DAY_MS = 24 * 60 * 60 * 1000;

module.exports = {
  ROOT_DIR,
  NODE_ENV,
  PORT,
  PUBLIC_URL,
  SESSION_SECRET,
  IS_DEFAULT_SESSION_SECRET,
  COOKIE_SECURE,
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  STUCK_DAYS,
  REMINDER_CRON,
  DAY_MS,
};
