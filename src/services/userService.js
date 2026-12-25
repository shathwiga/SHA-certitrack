// Users: student registration, login lookup, departments and staff account management.

const bcrypt = require('bcryptjs');
const { db } = require('../db/connection');
const { nowIso } = require('../utils/time');
const { ROLES, MANAGEABLE_STAFF_ROLES } = require('../config/constants');
const HttpError = require('../utils/httpError');

const BCRYPT_ROUNDS = 10;
// Used when the email does not exist, so response time does not reveal registered emails.
const DUMMY_HASH = bcrypt.hashSync('certitrack-dummy-password-1', BCRYPT_ROUNDS);

const SAFE_USER_COLUMNS = 'id, name, email, role, department_id, roll_no, is_active, created_at';
const STAFF_SELECT = `
  SELECT u.id, u.name, u.email, u.role, u.department_id, u.is_active, u.created_at,
         d.code AS department_code, d.name AS department_name
  FROM users u
  LEFT JOIN departments d ON d.id = u.department_id
`;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLL_RE = /^[A-Z0-9][A-Z0-9/-]{1,29}$/;

function clean(value) {
  return String(value ?? '').trim();
}

function normalizeEmail(value) {
  return clean(value).toLowerCase();
}

function validateName(rawName) {
  const name = clean(rawName);
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(400, 'Name must be between 2 and 80 characters.');
  }
  return name;
}

function validateEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address.');
  }
  return email;
}

function validatePassword(password) {
  const value = password === undefined || password === null ? '' : String(password);
  if (value.length < 8 || Buffer.byteLength(value, 'utf8') > 72) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw new HttpError(400, 'Password must include at least one letter and one number.');
  }
  return value;
}

function validateRollNo(rawRollNo) {
  const rollNo = clean(rawRollNo).toUpperCase();
  if (!ROLL_RE.test(rollNo)) {
    throw new HttpError(
      400,
      'Roll number must be 2 to 30 characters using letters, numbers, / or - only.'
    );
  }
  return rollNo;
}

function getDepartmentById(departmentId) {
  if (!Number.isInteger(departmentId) || departmentId < 1) return null;
  return db.prepare('SELECT id, code, name FROM departments WHERE id = ?').get(departmentId) || null;
}

function parseDepartmentId(rawValue) {
  const text = clean(rawValue);
  if (!/^\d{1,9}$/.test(text)) return null;
  const id = Number(text);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function listDepartments() {
  return db.prepare('SELECT id, code, name FROM departments ORDER BY code COLLATE NOCASE').all();
}

function findUserById(id) {
  return db.prepare(`SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`).get(id) || null;
}

function findUserByEmail(email) {
  return db.prepare('SELECT id FROM users WHERE email = ?').get(normalizeEmail(email)) || null;
}

function findUserByRollNo(rollNo) {
  return db.prepare('SELECT id FROM users WHERE roll_no = ?').get(clean(rollNo).toUpperCase()) || null;
}

function isUniqueConstraintError(err) {
  return Boolean(err && /UNIQUE constraint failed/i.test(String(err.message || '')));
}

// Returns { user, reason } where reason is null, 'invalid' or 'inactive'.
function authenticate(rawEmail, rawPassword) {
  const email = normalizeEmail(rawEmail);
  const password = rawPassword === undefined || rawPassword === null ? '' : String(rawPassword);

  if (!email || !password) {
    return { user: null, reason: 'invalid' };
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  const hash = row ? row.password_hash : DUMMY_HASH;
  const passwordOk = bcrypt.compareSync(password, hash);

  if (!row || !passwordOk) {
    return { user: null, reason: 'invalid' };
  }
  if (!row.is_active) {
    return { user: null, reason: 'inactive' };
  }

  const { password_hash, ...user } = row; // never send the hash outside this service
  return { user, reason: null };
}

function registerStudent(input = {}) {
  const name = validateName(input.name);
  const email = validateEmail(input.email);
  const password = validatePassword(input.password);
  const confirmPassword = input.confirmPassword === undefined ? password : String(input.confirmPassword);

  if (password !== confirmPassword) {
    throw new HttpError(400, 'Password and confirm password do not match.');
  }

  const rollNo = validateRollNo(input.rollNo);
  const departmentId = parseDepartmentId(input.departmentId);
  if (!departmentId || !getDepartmentById(departmentId)) {
    throw new HttpError(400, 'Please select a valid department.');
  }

  if (findUserByEmail(email)) {
    throw new HttpError(400, 'An account with this email already exists.');
  }
  if (findUserByRollNo(rollNo)) {
    throw new HttpError(400, 'This roll number is already registered.');
  }

  const passwordHash = bcrypt.hashSync(password, BCRYPT_ROUNDS);

  try {
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(name, email, passwordHash, ROLES.STUDENT, departmentId, rollNo, nowIso());
    return findUserById(Number(info.lastInsertRowid));
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(400, 'Email or roll number is already registered.');
    }
    throw err;
  }
}

function validateStaffRole(rawRole) {
  const role = clean(rawRole).toLowerCase();
  if (!MANAGEABLE_STAFF_ROLES.includes(role)) {
    throw new HttpError(400, 'Please select a valid staff role.');
  }
  return role;
}

function resolveStaffDepartment(role, rawDepartmentId) {
  // Mentor and HOD accounts belong to a department.
  if (role !== ROLES.HOD && role !== ROLES.MENTOR) return null;
  const departmentId = parseDepartmentId(rawDepartmentId);
  if (!departmentId || !getDepartmentById(departmentId)) {
    throw new HttpError(
      400,
      role === ROLES.MENTOR
        ? 'Mentor accounts must be assigned to a valid department.'
        : 'HOD accounts must be assigned to a valid department.'
    );
  }
  return departmentId;
}

function getStaffById(id) {
  const row = db.prepare(`${STAFF_SELECT} WHERE u.id = ? AND u.role <> 'student'`).get(id);
  if (!row) {
    throw new HttpError(404, 'Staff account not found.');
  }
  return row;
}

function listStaff() {
  return db
    .prepare(
      `${STAFF_SELECT}
       WHERE u.role <> 'student'
       ORDER BY
         CASE u.role
           WHEN 'admin' THEN 1
           WHEN 'dean' THEN 2
           WHEN 'ad' THEN 3
           WHEN 'hod' THEN 4
           ELSE 5
         END,
         u.name COLLATE NOCASE`
    )
    .all();
}

function countOtherActiveAdmins(excludeUserId) {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?")
    .get(excludeUserId);
  return Number(row.count);
}

function createStaff(input = {}) {
  const name = validateName(input.name);
  const email = validateEmail(input.email);
  const password = validatePassword(input.password);
  const role = validateStaffRole(input.role);
  const departmentId = resolveStaffDepartment(role, input.departmentId);

  if (findUserByEmail(email)) {
    throw new HttpError(400, 'An account with this email already exists.');
  }

  const passwordHash = bcrypt.hashSync(password, BCRYPT_ROUNDS);

  try {
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 1, ?)`
      )
      .run(name, email, passwordHash, role, departmentId, nowIso());
    return getStaffById(Number(info.lastInsertRowid));
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(400, 'An account with this email already exists.');
    }
    throw err;
  }
}

function updateStaff(targetId, input = {}, actingAdminId) {
  const target = getStaffById(targetId);

  const name = validateName(input.name);
  const email = validateEmail(input.email);
  const role = validateStaffRole(input.role);

  // An admin must not lock themselves out by changing their own role.
  if (target.id === actingAdminId && role !== ROLES.ADMIN) {
    throw new HttpError(400, 'You cannot change your own admin role.');
  }

  // Never allow the last active admin to be demoted.
  if (target.role === ROLES.ADMIN && target.is_active && role !== ROLES.ADMIN) {
    if (countOtherActiveAdmins(target.id) < 1) {
      throw new HttpError(400, 'At least one active admin account is required.');
    }
  }

  const departmentId = resolveStaffDepartment(role, input.departmentId);

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE email = ? AND id <> ?')
    .get(email, target.id);
  if (existingEmail) {
    throw new HttpError(400, 'An account with this email already exists.');
  }

  const rawPassword = input.password === undefined || input.password === null ? '' : String(input.password);
  let passwordHash = null;
  if (rawPassword !== '') {
    const password = validatePassword(rawPassword);
    passwordHash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  }

  try {
    if (passwordHash) {
      db.prepare(
        `UPDATE users
         SET name = ?, email = ?, role = ?, department_id = ?, password_hash = ?
         WHERE id = ?`
      ).run(name, email, role, departmentId, passwordHash, target.id);
    } else {
      db.prepare(
        `UPDATE users
         SET name = ?, email = ?, role = ?, department_id = ?
         WHERE id = ?`
      ).run(name, email, role, departmentId, target.id);
    }
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(400, 'An account with this email already exists.');
    }
    throw err;
  }

  return getStaffById(target.id);
}

function toggleStaffActive(targetId, actingAdminId) {
  const target = getStaffById(targetId);

  if (target.id === actingAdminId) {
    throw new HttpError(400, 'You cannot disable your own account.');
  }

  const nextActive = target.is_active ? 0 : 1;

  if (target.role === ROLES.ADMIN && target.is_active && nextActive === 0) {
    if (countOtherActiveAdmins(target.id) < 1) {
      throw new HttpError(400, 'At least one active admin account is required.');
    }
  }

  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(nextActive, target.id);
  return getStaffById(target.id);
}

module.exports = {
  listDepartments,
  findUserById,
  authenticate,
  registerStudent,
  listStaff,
  getStaffById,
  createStaff,
  updateStaff,
  toggleStaffActive,
  // exported for tests / seed helpers
  validatePassword,
};
