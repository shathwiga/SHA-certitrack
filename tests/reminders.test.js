// Stuck-file reminder tests (recipients, stage rules, 24-hour dedupe, terminal states).
// Uses its own temporary SQLite database.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'certitrack-reminders-'));
process.env.DB_PATH = path.join(tmpDir, 'reminders.db');
process.env.SESSION_SECRET = 'reminder-test-secret-not-used';
process.env.PUBLIC_URL = 'http://localhost:3000';
process.env.STUCK_DAYS = '3';
process.env.NODE_ENV = 'test';

const { db, initializeDatabase } = require('../src/db/connection');
const { seedTestData } = require('./seedTestData');
const requestService = require('../src/services/requestService');
const userService = require('../src/services/userService');
const reminderService = require('../src/services/reminderService');
const HttpError = require('../src/utils/httpError');
const { nowIso } = require('../src/utils/time');
const { STATUSES, NOTIFICATION_TYPES } = require('../src/config/constants');
const { DAY_MS } = require('../src/config/config');

let A;
let request;
let stageNow;

function newReminderRequest(student, purpose = 'Reminder test request') {
  return requestService.createRequest(student, { certificateType: 'BONAFIDE', purpose });
}

function maxNotificationId() {
  return Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM notifications').get().maxId);
}

function reminderRowsFor(requestId) {
  return db
    .prepare('SELECT * FROM notifications WHERE request_id = ? AND type = ? ORDER BY id ASC')
    .all(requestId, NOTIFICATION_TYPES.REMINDER);
}

function newReminderRecipients(requestId, afterId) {
  return reminderRowsFor(requestId)
    .filter((row) => row.id > afterId)
    .map((row) => row.user_id)
    .sort((a, b) => a - b);
}

function sortedIds(ids) {
  return [...ids].sort((a, b) => a - b);
}

before(() => {
  initializeDatabase();
  const seeded = seedTestData();
  A = seeded.accounts;
  request = newReminderRequest(A.student1);
  stageNow = new Date('2026-12-24T10:00:00.000Z');
});

after(() => {
  try {
    db.close();
  } catch (err) {
    // ignore
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (err) {
    // ignore
  }
});

test('SUBMITTED reminder goes to all active mentors + active admins (not HOD/AD/Dean/student), once per 24h', () => {
  assert.equal(request.status, STATUSES.SUBMITTED);

  // Not stuck yet: no notification.
  let result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.stuckCount, 0);
  assert.equal(reminderRowsFor(request.id).length, 0);

  // Make it look 4 days old.
  reminderService.makeRequestLookOld(request.id, { now: stageNow, days: 4 });

  const before = maxNotificationId();
  result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.stuckCount, 1);
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);
  assert.equal(result.skippedRecent, 0);

  const newRows = reminderRowsFor(request.id).filter((row) => row.id > before);
  assert.equal(newRows.length, 2);
  assert.deepEqual(sortedIds(newRows.map((row) => row.user_id)), sortedIds([A.mentor.id, A.admin.id]));
  for (const row of newRows) {
    assert.equal(row.type, 'REMINDER');
    assert.match(row.title, new RegExp(request.request_no));
    assert.match(row.message, new RegExp(request.request_no));
    assert.match(row.message, /Mentor/);
    assert.match(row.message, /3\+ days/);
  }

  const refreshed = requestService.getRequestRow(request.id);
  assert.equal(refreshed.last_reminded_at, nowIso(stageNow));
  assert.equal(refreshed.status, STATUSES.SUBMITTED, 'reminder must not change status');

  // 1 hour later: still within 24 hours -> skipped, no duplicate notifications.
  const oneHourLater = new Date(stageNow.getTime() + 60 * 60 * 1000);
  result = reminderService.runReminderCheck({ now: oneHourLater });
  assert.equal(result.remindedRequests, 0);
  assert.equal(result.notificationsCreated, 0);
  assert.equal(result.skippedRecent, 1);
  assert.equal(reminderRowsFor(request.id).length, 2);

  // 23 hours later: still skipped.
  result = reminderService.runReminderCheck({ now: new Date(stageNow.getTime() + 23 * 60 * 60 * 1000) });
  assert.equal(result.remindedRequests, 0);
  assert.equal(reminderRowsFor(request.id).length, 2);

  // After a full day (24h + 1s): reminder is sent again.
  result = reminderService.runReminderCheck({ now: new Date(stageNow.getTime() + DAY_MS + 1000) });
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);
  assert.equal(reminderRowsFor(request.id).length, 4);
});

test('MENTOR_APPROVED reminder goes to HOD of the request department + admins, and stage move clears cooldown', () => {
  request = requestService.act(request.id, A.mentor, 'APPROVE');
  assert.equal(request.status, STATUSES.MENTOR_APPROVED);
  assert.equal(request.last_reminded_at, null, 'a stage move must reset the reminder cooldown');

  stageNow = new Date(stageNow.getTime() + 30 * DAY_MS);
  reminderService.makeRequestLookOld(request.id, { now: stageNow, days: 4 });

  const before = maxNotificationId();
  const result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.stuckCount, 1);
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);

  assert.deepEqual(
    newReminderRecipients(request.id, before),
    sortedIds([A.hodCse.id, A.admin.id])
  );
  const newRows = reminderRowsFor(request.id).filter((row) => row.id > before);
  assert.match(newRows[0].message, /HOD \(CSE\)/);

  // Running again immediately does nothing.
  const again = reminderService.runReminderCheck({ now: new Date(stageNow.getTime() + 60 * 60 * 1000) });
  assert.equal(again.remindedRequests, 0);
  assert.equal(again.skippedRecent, 1);
});

test('HOD_APPROVED reminder goes to all active ADs + admins', () => {
  request = requestService.act(request.id, A.hodCse, 'APPROVE');
  assert.equal(request.status, STATUSES.HOD_APPROVED);

  stageNow = new Date(stageNow.getTime() + 30 * DAY_MS);
  reminderService.makeRequestLookOld(request.id, { now: stageNow, days: 4 });

  const before = maxNotificationId();
  const result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);
  assert.deepEqual(
    newReminderRecipients(request.id, before),
    sortedIds([A.ad.id, A.admin.id])
  );
});

test('AD_APPROVED reminder goes to all active Deans + admins', () => {
  request = requestService.act(request.id, A.ad, 'APPROVE');
  assert.equal(request.status, STATUSES.AD_APPROVED);

  stageNow = new Date(stageNow.getTime() + 30 * DAY_MS);
  reminderService.makeRequestLookOld(request.id, { now: stageNow, days: 4 });

  const before = maxNotificationId();
  const result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);
  assert.deepEqual(
    newReminderRecipients(request.id, before),
    sortedIds([A.dean.id, A.admin.id])
  );
});

test('Ready (not collected for 3+ days) reminds mentors + admins for follow-up', () => {
  request = requestService.act(request.id, A.dean, 'APPROVE');
  assert.equal(request.status, STATUSES.DEAN_APPROVED);

  stageNow = new Date(stageNow.getTime() + 30 * DAY_MS);
  reminderService.makeRequestLookOld(request.id, { now: stageNow, days: 4 });

  const before = maxNotificationId();
  const result = reminderService.runReminderCheck({ now: stageNow });
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 2);
  assert.deepEqual(
    newReminderRecipients(request.id, before),
    sortedIds([A.mentor.id, A.admin.id])
  );
  const rows = reminderRowsFor(request.id).filter((row) => row.id > before);
  assert.match(rows[0].message, /Ready for collection/);
});

test('terminal requests (COLLECTED / REJECTED) are never reminded and cannot be backdated', () => {
  request = requestService.act(request.id, A.mentor, 'COLLECT');
  assert.equal(request.status, STATUSES.COLLECTED);

  const future = new Date(stageNow.getTime() + 10 * DAY_MS);
  let result = reminderService.runReminderCheck({ now: future });
  assert.equal(result.stuckCount, 0);
  assert.equal(result.notificationsCreated, 0);

  assert.throws(
    () => reminderService.makeRequestLookOld(request.id, { now: future }),
    (err) => err instanceof HttpError && err.status === 400
  );

  const rejected = newReminderRequest(A.student2, 'Rejected reminder check');
  requestService.act(rejected.id, A.mentor, 'REJECT', { reason: 'Missing document' });

  result = reminderService.runReminderCheck({ now: future });
  assert.equal(result.stuckCount, 0);
  assert.equal(reminderRowsFor(rejected.id).length, 0);
  assert.throws(
    () => reminderService.makeRequestLookOld(rejected.id, { now: future }),
    (err) => err instanceof HttpError && err.status === 400
  );
});

test('if no HOD exists for the department, admins still receive the reminder', () => {
  const now = new Date();
  const insertDept = db.prepare('INSERT INTO departments (code, name, created_at) VALUES (?, ?, ?)');
  const mechId = Number(insertDept.run('MECH', 'Mechanical Engineering', nowIso(now)).lastInsertRowid);
  const mechStudent = userService.registerStudent({
    name: 'Mech Student',
    email: 'mech.student@test.local',
    password: 'StudentPass1',
    confirmPassword: 'StudentPass1',
    rollNo: 'MECH23001',
    departmentId: String(mechId),
  });

  const mechRequest = newReminderRequest(mechStudent, 'No HOD department test');
  requestService.act(mechRequest.id, A.mentor, 'APPROVE'); // MENTOR_APPROVED, waiting for MECH HOD
  reminderService.makeRequestLookOld(mechRequest.id, { now, days: 4 });

  const before = maxNotificationId();
  const result = reminderService.runReminderCheck({ now });
  assert.equal(result.stuckCount, 1);
  assert.equal(result.remindedRequests, 1);
  assert.equal(result.notificationsCreated, 1);
  assert.deepEqual(newReminderRecipients(mechRequest.id, before), [A.admin.id]);
});
