// Entry point: starts the SHA CertiTrack web server, the hourly reminder scheduler,
// and runs one reminder check immediately at startup.

const { loadEnv } = require('./src/config/loadEnv');
loadEnv();

const app = require('./src/app');
const config = require('./src/config/config');
const { DB_PATH, CONNECTION_LABEL } = require('./src/db/connection');
const { startReminderJob } = require('./src/jobs/reminderJob');

const server = app.listen(config.PORT, () => {
  console.log(`SHA CertiTrack is running at http://localhost:${config.PORT}`);
  console.log(`Public URL used in QR codes: ${config.PUBLIC_URL}`);
  console.log(`Session cookie secure mode: ${config.COOKIE_SECURE}`);
  console.log(`Database: ${CONNECTION_LABEL || `SQLite file (${DB_PATH})`}`);
  if (config.IS_DEFAULT_SESSION_SECRET) {
    console.warn('WARNING: SESSION_SECRET is not set. Copy .env.example to .env and set a long random secret.');
  }

  // Once at server start, then every hour (REMINDER_CRON, default "0 * * * *").
  startReminderJob();
});

module.exports = server;
