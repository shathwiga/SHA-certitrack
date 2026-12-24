// SQLite connection using Node's built-in node:sqlite module.
// No extra database package is needed.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(ROOT_DIR, process.env.DB_PATH)
  : path.join(DATA_DIR, 'certitrack.db');

// Make sure the data folder exists before SQLite tries to create the file.
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

// Foreign keys are OFF by default in SQLite, so turn them ON for this connection.
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

// Creates all tables and indexes from schema.sql. Safe to call more than once
// because every statement uses "IF NOT EXISTS".
function initializeDatabase() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);
  return db;
}

module.exports = { db, DB_PATH, initializeDatabase };
