// Database connection.
//
// - Normal / local runs use Node's built-in node:sqlite (no server needed).
// - When TURSO_DATABASE_URL + TURSO_AUTH_TOKEN are set (and DB_PATH is not set),
//   the app talks to Turso Cloud instead, so data survives Vercel cold starts.
//   src/db/tursoSync.js gives Turso the same simple synchronous API as node:sqlite.

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

// Explicit DB_PATH always means a local SQLite file (tests rely on this).
const USE_TURSO = Boolean(process.env.TURSO_DATABASE_URL) && !process.env.DB_PATH;

let db;
let DB_PATH;
let CONNECTION_LABEL;

if (USE_TURSO) {
  const { createTursoSyncDb } = require('./tursoSync');
  db = createTursoSyncDb({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN || '',
  });
  DB_PATH = process.env.TURSO_DATABASE_URL;
  CONNECTION_LABEL = `Turso Cloud (${process.env.TURSO_DATABASE_URL})`;
} else {
  const { DatabaseSync } = require('node:sqlite');
  DB_PATH = process.env.DB_PATH
    ? path.resolve(ROOT_DIR, process.env.DB_PATH)
    : path.join(DATA_DIR, 'certitrack.db');

  // Make sure the data folder exists before SQLite tries to create the file.
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  db = new DatabaseSync(DB_PATH);

  // Foreign keys are OFF by default in SQLite, so turn them ON for this connection.
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  CONNECTION_LABEL = `SQLite file (${DB_PATH})`;
}

// Columns in certificate_requests, in table order. Used when rebuilding an old
// table so existing requests are copied safely.
const REQUEST_COLUMNS = [
  'id',
  'request_no',
  'student_id',
  'department_id',
  'certificate_type',
  'purpose',
  'status',
  'qr_token',
  'rejection_reason',
  'rejected_by',
  'rejected_at',
  'last_action_at',
  'last_reminded_at',
  'collected_at',
  'collected_by',
  'created_at',
  'updated_at',
].join(', ');

function extractCreateTableSql(schemaSql, tableName) {
  const startMarker = `CREATE TABLE IF NOT EXISTS ${tableName} (`;
  const start = schemaSql.indexOf(startMarker);
  if (start === -1) {
    throw new Error(`Could not find CREATE TABLE for ${tableName} in schema.sql`);
  }
  // Table ends with a line containing only ");". Comments may contain semicolons,
  // so do not stop at the first semicolon.
  const end = schemaSql.indexOf('\n);', start);
  if (end === -1) {
    throw new Error(`Could not find end of CREATE TABLE for ${tableName} in schema.sql`);
  }
  return schemaSql.slice(start, end + 3);
}

// SQLite cannot ALTER a CHECK constraint in place. Older databases only allow
// the first 3 certificate types, so rebuild that one table when we see an old
// constraint. Data in certificate_requests (and its request ids) is preserved.
function migrateCertificateTypes(schemaSql) {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'certificate_requests'")
    .get();
  if (!row || !row.sql || row.sql.includes("'TENTH_CERTIFICATE'")) return;

  const createSql = extractCreateTableSql(schemaSql, 'certificate_requests').replace(
    'CREATE TABLE IF NOT EXISTS certificate_requests',
    'CREATE TABLE certificate_requests_migrated'
  );

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE');
    db.exec('DROP TABLE IF EXISTS certificate_requests_migrated;');
    db.exec(createSql);
    db.exec(
      `INSERT INTO certificate_requests_migrated (${REQUEST_COLUMNS})
       SELECT ${REQUEST_COLUMNS} FROM certificate_requests;`
    );
    db.exec('DROP TABLE certificate_requests;');
    db.exec('ALTER TABLE certificate_requests_migrated RENAME TO certificate_requests;');

    const brokenLinks = db.prepare('PRAGMA foreign_key_check').all();
    if (brokenLinks.length > 0) {
      throw new Error('Certificate request migration found broken foreign key links.');
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackErr) {
      // ignore rollback errors, rethrow original
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

// Creates all tables and indexes from schema.sql. Safe to call more than once
// because every statement uses "IF NOT EXISTS". Also upgrades old databases.
function initializeDatabase() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);
  migrateCertificateTypes(schemaSql);
  // Rebuild dropped the old table's indexes, so recreate any missing ones.
  db.exec(schemaSql);
  return db;
}

module.exports = { db, DB_PATH, CONNECTION_LABEL, USE_TURSO, initializeDatabase };
