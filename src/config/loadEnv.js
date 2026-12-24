// Loads the project .env file (if it exists) before other modules read process.env.
// server.js and the db scripts call this; tests can set env variables directly.

const fs = require('node:fs');
const path = require('node:path');

const ENV_PATH = path.join(__dirname, '..', '..', '.env');

function loadEnv() {
  if (fs.existsSync(ENV_PATH)) {
    process.loadEnvFile(ENV_PATH);
  }
}

module.exports = { loadEnv, ENV_PATH };
