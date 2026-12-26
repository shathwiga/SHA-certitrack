// Vercel serverless entry point.
//
// - With TURSO_DATABASE_URL + TURSO_AUTH_TOKEN set, all data is stored in
//   Turso Cloud and stays permanent across cold starts (recommended).
// - Without Turso, this falls back to a temporary SQLite file in /tmp and seeds
//   demo accounts on a cold start. That data disappears when Vercel recycles
//   the function, so it is only for quick demos.

const os = require('node:os');
const path = require('node:path');
const { loadEnv } = require('../src/config/loadEnv');
loadEnv();

const hasTurso = Boolean(process.env.TURSO_DATABASE_URL);
if (process.env.VERCEL && !hasTurso) {
  process.env.DB_PATH = path.join(os.tmpdir(), 'certitrack.db');
}

const { db, initializeDatabase, USE_TURSO } = require('../src/db/connection');
initializeDatabase();

const userCount = Number(db.prepare('SELECT COUNT(*) AS count FROM users').get().count);
if (userCount === 0) {
  // Vercel / Turso starts with an empty database: add the demo departments and accounts.
  // Locally, run "npm run seed" yourself so a real database is never auto-seeded.
  if (process.env.VERCEL || USE_TURSO) {
    const { runSeed } = require('../src/db/seed');
    runSeed({ silent: true });
  }
}

const app = require('../src/app');

module.exports = app;
