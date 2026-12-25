// Seed script: npm run seed
// Creates demo departments and accounts. Safe to run again:
// existing accounts are left untouched (passwords are not reset).
// Also used by api/index.js for Vercel cold-start demo seeding.

const bcrypt = require('bcryptjs');
const { loadEnv } = require('../config/loadEnv');
loadEnv();

const { db, initializeDatabase, DB_PATH } = require('./connection');
const { DEMO_ACCOUNTS, DEMO_DEPARTMENTS } = require('./demoAccounts');
const { nowIso } = require('../utils/time');

function runSeed({ silent = false } = {}) {
  initializeDatabase();

  const created = [];
  const skipped = [];
  const now = nowIso();

  db.exec('BEGIN IMMEDIATE');
  try {
    // Departments
    for (const department of DEMO_DEPARTMENTS) {
      db.prepare('INSERT OR IGNORE INTO departments (code, name, created_at) VALUES (?, ?, ?)').run(
        department.code,
        department.name,
        now
      );
    }

    const getDepartmentId = db.prepare('SELECT id FROM departments WHERE code = ?');

    // Accounts
    for (const account of DEMO_ACCOUNTS) {
      const email = account.email.toLowerCase();
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);

      if (existing) {
        skipped.push(account.email);
        continue;
      }

      let departmentId = null;
      if (account.departmentCode) {
        const department = getDepartmentId.get(account.departmentCode);
        if (!department) throw new Error(`Missing department: ${account.departmentCode}`);
        departmentId = department.id;
      }

      const passwordHash = bcrypt.hashSync(account.password, 10);
      db.prepare(
        `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        account.name,
        email,
        passwordHash,
        account.role,
        departmentId,
        account.rollNo,
        now
      );
      created.push(account.email);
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

  if (!silent) {
    console.log('SHA CertiTrack seed finished.');
    console.log(`Database: ${DB_PATH}`);
    console.log(`Departments ready: ${DEMO_DEPARTMENTS.map((d) => d.code).join(', ')}`);
    console.log(`Accounts created (${created.length}): ${created.join(', ') || 'none'}`);
    console.log(`Accounts skipped, already existed (${skipped.length}): ${skipped.join(', ') || 'none'}`);
    console.log('');
    console.log('Demo logins (also listed in README.md):');
    for (const account of DEMO_ACCOUNTS) {
      console.log(`  ${account.role.padEnd(9)} ${account.email.padEnd(27)} ${account.password}`);
    }
  }

  return { created, skipped };
}

if (require.main === module) {
  runSeed();
}

module.exports = { runSeed };
