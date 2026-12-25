// Vercel serverless entry point.
// Vercel functions can only write inside /tmp, so this uses a temporary SQLite
// database and seeds the demo accounts on a cold start. Data resets when Vercel
// recycles the function; for permanent data use a hosted database.

const os = require('node:os');
const path = require('node:path');
const { loadEnv } = require('../src/config/loadEnv');
loadEnv();

if (process.env.VERCEL) {
  // Keep the SQLite file in the writable temp folder. Vercel's project folder is read-only.
  // On Vercel Linux os.tmpdir() is /tmp.
  process.env.DB_PATH = path.join(os.tmpdir(), 'certitrack.db');
}

const { db, initializeDatabase } = require('../src/db/connection');
initializeDatabase();

if (process.env.VERCEL) {
  const userCount = Number(db.prepare('SELECT COUNT(*) AS count FROM users').get().count);
  if (userCount === 0) {
    const { runSeed } = require('../src/db/seed');
    runSeed({ silent: true });
  }
}

const app = require('../src/app');

module.exports = app;
