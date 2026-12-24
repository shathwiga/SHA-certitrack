// Rotate demo account passwords to new random values.
// Run this BEFORE exposing the app through a tunnel:
//   npm run rotate-demo-passwords
// New passwords are written to .demo-credentials.txt (gitignored) and printed once.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const { loadEnv, ENV_PATH } = require('../config/loadEnv');
loadEnv();

const { db, initializeDatabase, DB_PATH } = require('./connection');
const { DEMO_ACCOUNTS } = require('./demoAccounts');
const { ROOT_DIR } = require('../config/config');

initializeDatabase();

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%*-_';
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

function randomChar(chars) {
  return chars[crypto.randomInt(chars.length)];
}

function generatePassword(length = 16) {
  const chars = [
    randomChar(LOWER),
    randomChar(UPPER),
    randomChar(DIGITS),
    randomChar(SYMBOLS),
  ];
  while (chars.length < length) chars.push(randomChar(ALL));
  // Fisher-Yates shuffle using crypto randomness.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const updated = [];
const missing = [];

db.exec('BEGIN IMMEDIATE');
try {
  for (const account of DEMO_ACCOUNTS) {
    const user = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(account.email.toLowerCase());
    if (!user) {
      missing.push(account.email);
      continue;
    }

    const newPassword = generatePassword(16);
    const hash = bcrypt.hashSync(newPassword, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    updated.push({
      name: account.name,
      role: account.role,
      email: account.email,
      password: newPassword,
    });
  }
  db.exec('COMMIT');
} catch (err) {
  try {
    db.exec('ROLLBACK');
  } catch (rollbackErr) {
    // ignore rollback errors, rethrow original
  }
  throw err;
}

const lines = [
  'SHA CertiTrack - rotated demo credentials (DO NOT COMMIT)',
  `Generated: ${new Date().toISOString()}`,
  `Database: ${DB_PATH}`,
  `Env file: ${ENV_PATH}${fs.existsSync(ENV_PATH) ? '' : ' (not created yet)'}`,
  '',
  'Role      Email                          Password',
  '--------  -----------------------------  ----------------',
  ...updated.map((u) => `${u.role.padEnd(9)} ${u.email.padEnd(29)} ${u.password}`),
];

if (missing.length) {
  lines.push('', `Missing accounts not found (run npm run seed first): ${missing.join(', ')}`);
}

const credentialsPath = path.join(ROOT_DIR, '.demo-credentials.txt');
fs.writeFileSync(credentialsPath, `${lines.join('\n')}\n`, 'utf8');

console.log(`Passwords rotated for ${updated.length} demo account(s).`);
if (missing.length) {
  console.log(`Skipped (accounts not found): ${missing.join(', ')}`);
}
console.log(`New credentials saved to: ${credentialsPath}`);
console.log('');
console.log(lines.join('\n'));
