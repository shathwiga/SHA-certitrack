// Shared helper for tests: inserts 2 departments and test accounts directly into SQLite.

const bcrypt = require('bcryptjs');

// Low rounds keep the tests fast. The real app uses 10 rounds.
const TEST_BCRYPT_ROUNDS = 4;

function seedTestData() {
  const { db } = require('../src/db/connection');
  const now = new Date().toISOString();

  const insertDept = db.prepare('INSERT INTO departments (code, name, created_at) VALUES (?, ?, ?)');
  const cseId = Number(insertDept.run('CSE', 'Computer Science and Engineering', now).lastInsertRowid);
  const eceId = Number(insertDept.run('ECE', 'Electronics and Communication Engineering', now).lastInsertRowid);

  const insertUser = db.prepare(
    `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  );

  const makeUser = (name, email, password, role, departmentId, rollNo) =>
    Number(
      insertUser.run(
        name,
        email,
        bcrypt.hashSync(password, TEST_BCRYPT_ROUNDS),
        role,
        departmentId,
        rollNo,
        now
      ).lastInsertRowid
    );

  const ids = {
    admin: makeUser('Test Admin', 'admin@test.local', 'AdminPass1', 'admin', null, null),
    mentor: makeUser('Test Mentor', 'mentor@test.local', 'MentorPass1', 'mentor', null, null),
    ad: makeUser('Test AD', 'ad@test.local', 'AdPass1', 'ad', null, null),
    dean: makeUser('Test Dean', 'dean@test.local', 'DeanPass1', 'dean', null, null),
    hodCse: makeUser('Test HOD CSE', 'hod.cse@test.local', 'HodCsePass1', 'hod', cseId, null),
    hodEce: makeUser('Test HOD ECE', 'hod.ece@test.local', 'HodEcePass1', 'hod', eceId, null),
    student1: makeUser('Test Student One', 'student1@test.local', 'StudentPass1', 'student', cseId, 'CSE23001'),
    student2: makeUser('Test Student Two', 'student2@test.local', 'StudentPass1', 'student', cseId, 'CSE23002'),
    student3: makeUser('Test Student Three', 'student3@test.local', 'StudentPass1', 'student', eceId, 'ECE23001'),
  };

  const selectUser = db.prepare(
    'SELECT id, name, email, role, department_id, roll_no, is_active FROM users WHERE id = ?'
  );

  const accounts = {
    admin: selectUser.get(ids.admin),
    mentor: selectUser.get(ids.mentor),
    ad: selectUser.get(ids.ad),
    dean: selectUser.get(ids.dean),
    hodCse: selectUser.get(ids.hodCse),
    hodEce: selectUser.get(ids.hodEce),
    student1: selectUser.get(ids.student1),
    student2: selectUser.get(ids.student2),
    student3: selectUser.get(ids.student3),
  };

  return {
    accounts,
    ids,
    departments: { cseId, eceId },
    logins: {
      admin: ['admin@test.local', 'AdminPass1'],
      mentor: ['mentor@test.local', 'MentorPass1'],
      ad: ['ad@test.local', 'AdPass1'],
      dean: ['dean@test.local', 'DeanPass1'],
      hodCse: ['hod.cse@test.local', 'HodCsePass1'],
      hodEce: ['hod.ece@test.local', 'HodEcePass1'],
      student1: ['student1@test.local', 'StudentPass1'],
      student2: ['student2@test.local', 'StudentPass1'],
      student3: ['student3@test.local', 'StudentPass1'],
    },
  };
}

module.exports = { seedTestData };
