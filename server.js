// Entry point: starts the CertiTrack web server.

const fs = require('node:fs');
const path = require('node:path');

// Load a local .env file if the user created one. Nothing breaks if it is missing.
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const app = require('./src/app');
const { DB_PATH } = require('./src/db/connection');

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`CertiTrack is running at http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);
});
