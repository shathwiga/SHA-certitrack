// Stage-rule + security unit tests (no HTTP). Run with: npm test
// Uses a temporary SQLite database, never the real data/certitrack.db.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'certitrack-unit-'));
process.env.DB_PATH = path.join(tmpDir, 'unit.db');
process.env.SESSION_SECRET = 'unit-test-session-secret-not-used';
process.env.PUBLIC_URL = 'http://localhost:3000';
process.env.STUCK_DAYS = '3';
process.env.NODE_ENV = 'test';

const { db, initializeDatabase } = require('../src/db/connection');
const { seedTestData } = require('./seedTestData');
const requestService = require('../src/services/requestService');
const notificationService = require('../src/services/notificationService');
const reminderService = require('../src/services/reminderService');
const { toCsv } = require('../src/utils/csv');
const { formatIST } = require('../src/utils/time');
const HttpError = require('../src/utils/httpError');
const {
  ROLES,
  STATUSES,
  HISTORY_ACTIONS,
  READY_MESSAGE,
} = require('../src/config/constants');

let seeded;
let A;

function newRequest(student, purpose = 'Needed for bank education loan') {
  return requestService.createRequest(student || A.student1, {
    certificateType: 'BONAFIDE',
    purpose,
  });
}

function act(request, actor, action = 'APPROVE', payload = {}) {
  return requestService.act(request.id, actor, action, payload);
}

function approveThreeStages(request) {
  act(request, A.clerk);
  act(request, A.hodCse);
  return act(request, A.principal);
}

function historyFor(requestId) {
  return requestService.listHistory(requestId);
}

function notificationsFor(requestId) {
  return db.prepare('SELECT * FROM notifications WHERE request_id = ? ORDER BY id').all(requestId);
}

function expectHttpError(fn, status, pattern) {
  let thrown = null;
  try {
    fn();
  } catch (err) {
    thrown = err;
  }
  assert.ok(thrown, 'Expected the call to throw an error, but it succeeded.');
  assert.ok(
    thrown instanceof HttpError,
    `Expected HttpError, got ${thrown.name}: ${thrown.message}`
  );
  assert.equal(thrown.status, status, `Wrong status (${thrown.message})`);
  if (pattern) {
    assert.match(thrown.message, pattern);
  }
  return thrown;
}

before(() => {
  initializeDatabase();
  seeded = seedTestData();
  A = seeded.accounts;
});

after(() => {
  try {
    db.close();
  } catch (err) {
    // ignore close errors during cleanup
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (err) {
    // temp files are cleaned by the OS if still locked
  }
});

// ---------------------------------------------------------------------------
// Student submission
// ---------------------------------------------------------------------------

test('student submission creates request no, secure random token and SUBMIT history', () => {
  const first = newRequest(A.student1);
  const second = newRequest(A.student1);

  assert.equal(first.status, STATUSES.SUBMITTED);
  assert.match(first.request_no, /^CERT-\d{4}-\d{4,}$/);
  assert.notEqual(first.request_no, second.request_no);

  // crypto.randomBytes(32).toString('base64url') is 43 URL-safe characters.
  assert.match(first.qr_token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.qr_token, second.qr_token);
  assert.notEqual(first.qr_token, String(first.id));
  assert.ok(!first.qr_token.includes(first.request_no), 'token must be separate from the request number');

  const history = historyFor(first.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].action, HISTORY_ACTIONS.SUBMIT);
  assert.equal(history[0].from_status, null);
  assert.equal(history[0].to_status, STATUSES.SUBMITTED);
  assert.equal(history[0].actor_id, A.student1.id);
  assert.equal(history[0].actor_role, ROLES.STUDENT);
  assert.ok(first.last_action_at);
});

test('only students can create requests', () => {
  for (const actor of [A.clerk, A.hodCse, A.principal, A.admin]) {
    expectHttpError(
      () => requestService.createRequest(actor, { certificateType: 'BONAFIDE', purpose: 'Test' }),
      403,
      /only students/i
    );
  }
});

test('submission rejects empty or invalid input', () => {
  expectHttpError(
    () => requestService.createRequest(A.student1, { certificateType: 'INVALID', purpose: 'Need it' }),
    400,
    /valid certificate type/i
  );
  expectHttpError(
    () => requestService.createRequest(A.student1, { certificateType: 'BONAFIDE', purpose: '   ' }),
    400,
    /reason/i
  );
  expectHttpError(
    () => requestService.createRequest(A.student1, { certificateType: 'BONAFIDE' }),
    400,
    /reason/i
  );
  expectHttpError(
    () =>
      requestService.createRequest(A.student1, {
        certificateType: 'BONAFIDE',
        purpose: 'x'.repeat(1001),
      }),
    400,
    /1000 characters/i
  );
});

test('student cannot see another student request (detail, slip data, status, list)', () => {
  const request = newRequest(A.student1);

  expectHttpError(
    () => requestService.getRequestForStudent(request.id, A.student2.id),
    404,
    /not found/i
  );
  expectHttpError(
    () => requestService.getRequestForStudent(request.id, A.student3.id),
    404,
    /not found/i
  );

  // Owner can load it.
  const own = requestService.getRequestForStudent(request.id, A.student1.id);
  assert.equal(own.id, request.id);

  const otherList = requestService.listRequestsForStudent(A.student2.id);
  assert.ok(!otherList.some((item) => item.id === request.id));
});

// ---------------------------------------------------------------------------
// Stage rules: role + status enforcement
// ---------------------------------------------------------------------------

test('wrong roles cannot approve at SUBMITTED and the request does not change', () => {
  const request = newRequest(A.student1);

  for (const actor of [A.hodCse, A.hodEce, A.principal, A.admin, A.student2]) {
    expectHttpError(() => act(request, actor), 403);
  }

  const after = requestService.getRequestRow(request.id);
  assert.equal(after.status, STATUSES.SUBMITTED);
  assert.equal(historyFor(request.id).length, 1);
  assert.equal(notificationsFor(request.id).length, 0);
});

test('clerk approves SUBMITTED -> CLERK_APPROVED with history + student notification', () => {
  const request = newRequest(A.student1);
  const updated = act(request, A.clerk);

  assert.equal(updated.status, STATUSES.CLERK_APPROVED);

  const history = historyFor(request.id);
  assert.equal(history.length, 2);
  assert.equal(history[1].action, HISTORY_ACTIONS.APPROVE);
  assert.equal(history[1].from_status, STATUSES.SUBMITTED);
  assert.equal(history[1].to_status, STATUSES.CLERK_APPROVED);
  assert.equal(history[1].actor_id, A.clerk.id);
  assert.equal(history[1].actor_role, ROLES.CLERK);

  const notes = notificationsFor(request.id);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].user_id, A.student1.id);
  assert.equal(notes[0].type, 'STATUS_UPDATE');
  assert.match(notes[0].message, new RegExp(request.request_no));
  assert.match(notes[0].message, /Clerk/i);
});

test('stages cannot be skipped and double approval is blocked', () => {
  const request = newRequest(A.student1);

  // Stage 1: only clerk.
  expectHttpError(() => act(request, A.hodCse), 403);
  expectHttpError(() => act(request, A.principal), 403);
  act(request, A.clerk);

  // Stage 2: only HOD of the same department. Clerk and principal cannot skip ahead.
  expectHttpError(() => act(request, A.clerk), 403, /HOD/i);
  expectHttpError(() => act(request, A.principal), 403, /HOD/i);
  expectHttpError(() => act(request, A.hodEce), 403);
  act(request, A.hodCse);

  // Stage 3: only principal.
  expectHttpError(() => act(request, A.clerk), 403, /Principal/i);
  expectHttpError(() => act(request, A.hodCse), 403, /Principal/i);
  const ready = act(request, A.principal);
  assert.equal(ready.status, STATUSES.PRINCIPAL_APPROVED);

  // Double approval at Ready: the principal cannot approve again.
  expectHttpError(() => act(request, A.principal), 409, /already approved/i);
  // HOD cannot act on a Ready request either (it has moved past the HOD stage).
  expectHttpError(() => act(request, A.hodCse), 409, /already approved/i);

  assert.equal(requestService.getRequestRow(request.id).status, STATUSES.PRINCIPAL_APPROVED);
  assert.deepEqual(
    historyFor(request.id).map((h) => h.action),
    ['SUBMIT', 'APPROVE', 'APPROVE', 'APPROVE']
  );
});

test('Ready sends the exact student notification message "Your certificate is ready. Please come and collect it."', () => {
  const request = newRequest(A.student1);
  const ready = approveThreeStages(request);

  assert.equal(ready.status, STATUSES.PRINCIPAL_APPROVED);

  const notes = notificationsFor(request.id);
  const readyNote = notes[notes.length - 1];
  assert.equal(readyNote.user_id, A.student1.id);
  assert.equal(readyNote.type, 'STATUS_UPDATE');
  assert.equal(readyNote.message, READY_MESSAGE);
  assert.equal(readyNote.message, 'Your certificate is ready. Please come and collect it.');

  const payload = requestService.buildStatusPayload(ready, historyFor(request.id));
  assert.equal(payload.statusLabel, 'Ready');
  assert.equal(payload.readyMessage, 'Your certificate is ready. Please come and collect it.');
  assert.equal(payload.isTerminal, false);

  const timeline = payload.timeline;
  assert.deepEqual(
    timeline.map((n) => n.key),
    ['clerk', 'hod', 'principal', 'ready', 'collected']
  );
  assert.equal(timeline.find((n) => n.key === 'ready').state, 'done');
  assert.equal(timeline.find((n) => n.key === 'collected').state, 'pending');
  for (const node of timeline.slice(0, 4)) {
    assert.ok(node.formattedAt, `Timeline node ${node.key} must have IST time`);
  }
});

// ---------------------------------------------------------------------------
// HOD department isolation
// ---------------------------------------------------------------------------

test('HOD only sees and acts on their own department', () => {
  const eceRequest = newRequest(A.student3, 'ECE student request');

  // Even before clerk approval, CSE HOD cannot view/approve/scan the ECE request.
  expectHttpError(() => requestService.getStaffRequest(eceRequest.id, A.hodCse), 403, /own department/i);
  expectHttpError(() => act(eceRequest, A.hodCse), 403, /own department/i);
  expectHttpError(
    () => requestService.scanRequestForStaff(eceRequest.qr_token, A.hodCse),
    403,
    /own department/i
  );

  act(eceRequest, A.clerk);

  const cseQueue = requestService.getStaffPendingRequests(A.hodCse);
  const eceQueue = requestService.getStaffPendingRequests(A.hodEce);
  assert.ok(!cseQueue.some((item) => item.id === eceRequest.id), 'CSE HOD queue must not show ECE request');
  assert.ok(eceQueue.some((item) => item.id === eceRequest.id), 'ECE HOD queue must show ECE request');

  expectHttpError(() => act(eceRequest, A.hodCse), 403, /own department/i);
  expectHttpError(() => requestService.getStaffRequest(eceRequest.id, A.hodCse), 403);

  const approved = act(eceRequest, A.hodEce);
  assert.equal(approved.status, STATUSES.HOD_APPROVED);
  const lastHistory = historyFor(eceRequest.id).pop();
  assert.equal(lastHistory.actor_id, A.hodEce.id);
  assert.equal(lastHistory.actor_role, ROLES.HOD);

  // CSE HOD also cannot view the CSE request of another department counterpart.
  const cseRequest = newRequest(A.student1);
  expectHttpError(() => requestService.getStaffRequest(cseRequest.id, A.hodEce), 403);
});

// ---------------------------------------------------------------------------
// Rejections
// ---------------------------------------------------------------------------

test('rejection reason is mandatory and REJECTED is final', () => {
  const request = newRequest(A.student1);

  expectHttpError(() => act(request, A.clerk, 'REJECT', { reason: '' }), 400, /reason is required/i);
  expectHttpError(() => act(request, A.clerk, 'REJECT', { reason: '   ' }), 400, /reason is required/i);
  expectHttpError(() => act(request, A.clerk, 'REJECT', {}), 400, /reason is required/i);
  expectHttpError(
    () => act(request, A.clerk, 'REJECT', { reason: 'x'.repeat(1001) }),
    400,
    /1000 characters/i
  );

  // Still SUBMITTED after failed rejection attempts.
  assert.equal(requestService.getRequestRow(request.id).status, STATUSES.SUBMITTED);

  // Wrong role cannot reject either.
  expectHttpError(
    () => act(request, A.principal, 'REJECT', { reason: 'Not my stage' }),
    403
  );

  const rejected = act(request, A.clerk, 'REJECT', { reason: 'Incomplete details' });
  assert.equal(rejected.status, STATUSES.REJECTED);
  assert.equal(rejected.rejection_reason, 'Incomplete details');
  assert.equal(rejected.rejected_by, A.clerk.id);
  assert.ok(rejected.rejected_at);

  const history = historyFor(request.id);
  const last = history[history.length - 1];
  assert.equal(last.action, HISTORY_ACTIONS.REJECT);
  assert.equal(last.from_status, STATUSES.SUBMITTED);
  assert.equal(last.to_status, STATUSES.REJECTED);
  assert.equal(last.note, 'Incomplete details');

  const notes = notificationsFor(request.id);
  assert.match(notes[notes.length - 1].message, /Incomplete details/);

  // A rejected request is final.
  expectHttpError(() => act(request, A.clerk), 409, /already closed/i);
  expectHttpError(() => act(request, A.hodCse), 409, /already closed/i);
  expectHttpError(() => act(request, A.principal), 409, /already closed/i);
  expectHttpError(() => act(request, A.clerk, 'COLLECT'), 409, /already closed/i);
  assert.equal(requestService.getRequestRow(request.id).status, STATUSES.REJECTED);
});

test('HOD can reject at CLERK_APPROVED and principal can reject at HOD_APPROVED', () => {
  const r1 = newRequest(A.student1);
  act(r1, A.clerk);
  expectHttpError(() => act(r1, A.principal, 'REJECT', { reason: 'Too early' }), 403);
  const rejectedByHod = act(r1, A.hodCse, 'REJECT', { reason: 'Not eligible' });
  assert.equal(rejectedByHod.status, STATUSES.REJECTED);
  assert.equal(rejectedByHod.rejection_reason, 'Not eligible');

  const r2 = newRequest(A.student2);
  act(r2, A.clerk);
  act(r2, A.hodCse);
  expectHttpError(() => act(r2, A.clerk, 'REJECT', { reason: 'Too late for clerk' }), 403);
  expectHttpError(
    () => act(r2, A.hodCse, 'REJECT', { reason: 'Too late for HOD' }),
    403
  );
  const rejectedByPrincipal = act(r2, A.principal, 'REJECT', { reason: 'Seat not confirmed' });
  assert.equal(rejectedByPrincipal.status, STATUSES.REJECTED);
  assert.equal(rejectedByPrincipal.rejection_reason, 'Seat not confirmed');
  assert.equal(rejectedByPrincipal.rejected_by, A.principal.id);
});

// ---------------------------------------------------------------------------
// Collection
// ---------------------------------------------------------------------------

test('only the clerk can collect, only after Ready, and COLLECTED is final', () => {
  const request = newRequest(A.student1);

  // Cannot collect before Ready.
  expectHttpError(() => act(request, A.clerk, 'COLLECT'), 409, /only ready requests/i);

  act(request, A.clerk);
  act(request, A.hodCse);
  act(request, A.principal);

  for (const actor of [A.principal, A.hodCse, A.admin, A.student1]) {
    expectHttpError(() => act(request, actor, 'COLLECT'), 403);
  }

  // Reject is not allowed once a request is Ready.
  expectHttpError(
    () => act(request, A.principal, 'REJECT', { reason: 'Changed mind' }),
    409
  );

  const collected = act(request, A.clerk, 'COLLECT');
  assert.equal(collected.status, STATUSES.COLLECTED);
  assert.equal(collected.collected_by, A.clerk.id);
  assert.ok(collected.collected_at);
  assert.equal(collected.collected_by_name, A.clerk.name);

  const history = historyFor(request.id);
  const last = history[history.length - 1];
  assert.equal(last.action, HISTORY_ACTIONS.COLLECT);
  assert.equal(last.from_status, STATUSES.PRINCIPAL_APPROVED);
  assert.equal(last.to_status, STATUSES.COLLECTED);
  assert.equal(last.actor_role, ROLES.CLERK);

  const notes = notificationsFor(request.id);
  assert.match(notes[notes.length - 1].message, /collected/i);

  const payload = requestService.buildStatusPayload(collected, history);
  assert.equal(payload.isTerminal, true);
  assert.equal(payload.timeline.find((n) => n.key === 'collected').state, 'done');

  // Terminal: no more actions.
  expectHttpError(() => act(request, A.clerk, 'COLLECT'), 409, /already closed/i);
  expectHttpError(() => act(request, A.clerk), 409, /already closed/i);
  expectHttpError(() => act(request, A.principal, 'REJECT', { reason: 'Nope' }), 409, /already closed/i);
});

test('admin can never approve, reject or collect', () => {
  const request = newRequest(A.student1);

  expectHttpError(() => act(request, A.admin), 403);
  expectHttpError(() => act(request, A.admin, 'REJECT', { reason: 'Admin says no' }), 403);
  expectHttpError(() => act(request, A.admin, 'COLLECT'), 403);

  act(request, A.clerk);
  expectHttpError(() => act(request, A.admin), 403, /only clerk, hod or principal/i);
  act(request, A.hodCse);
  expectHttpError(() => act(request, A.admin), 403);
  act(request, A.principal);
  expectHttpError(() => act(request, A.admin, 'COLLECT'), 403);

  assert.equal(requestService.getRequestRow(request.id).status, STATUSES.PRINCIPAL_APPROVED);
  // Admin can view the request read-only.
  const adminView = requestService.getAdminRequest(request.id);
  assert.equal(adminView.id, request.id);
});

// ---------------------------------------------------------------------------
// Pending queues
// ---------------------------------------------------------------------------

test('each staff role sees only the requests its stage is responsible for', () => {
  const request = newRequest(A.student1);
  const contains = (actor, r) =>
    requestService.getStaffPendingRequests(actor).some((item) => item.id === r.id);

  assert.ok(contains(A.clerk, request));
  assert.ok(!contains(A.hodCse, request));
  assert.ok(!contains(A.principal, request));

  act(request, A.clerk); // CLERK_APPROVED -> HOD
  assert.ok(!contains(A.clerk, request));
  assert.ok(contains(A.hodCse, request));
  assert.ok(!contains(A.principal, request));

  act(request, A.hodCse); // HOD_APPROVED -> Principal
  assert.ok(!contains(A.clerk, request));
  assert.ok(!contains(A.hodCse, request));
  assert.ok(contains(A.principal, request));

  act(request, A.principal); // PRINCIPAL_APPROVED -> Clerk collects
  assert.ok(contains(A.clerk, request));
  assert.ok(!contains(A.principal, request));
  assert.equal(requestService.getAllowedActions(requestService.getRequestRow(request.id), A.clerk).canCollect, true);
  assert.equal(requestService.getAllowedActions(requestService.getRequestRow(request.id), A.principal).canApprove, false);

  act(request, A.clerk, 'COLLECT');
  assert.ok(!contains(A.clerk, request));
});

// ---------------------------------------------------------------------------
// Scanning / desk receipts
// ---------------------------------------------------------------------------

test('staff scan records a desk receipt without changing status; accepts token, URL, request no or id', () => {
  const request = newRequest(A.student2);

  const first = requestService.scanRequestForStaff(request.qr_token, A.clerk);
  assert.equal(first.id, request.id);
  assert.equal(first.status, STATUSES.SUBMITTED);

  const history = historyFor(request.id);
  const scanRow = history[history.length - 1];
  assert.equal(scanRow.action, HISTORY_ACTIONS.SCAN);
  assert.equal(scanRow.from_status, STATUSES.SUBMITTED);
  assert.equal(scanRow.to_status, STATUSES.SUBMITTED);
  assert.equal(scanRow.actor_id, A.clerk.id);
  assert.equal(scanRow.actor_role, ROLES.CLERK);
  assert.match(scanRow.note, /File received at Clerk desk/);

  // Full QR URL from PUBLIC_URL
  requestService.scanRequestForStaff(`http://localhost:3000/scan/${request.qr_token}`, A.clerk);
  // Request number
  requestService.scanRequestForStaff(request.request_no.toLowerCase(), A.clerk);
  // Numeric request id
  requestService.scanRequestForStaff(String(request.id), A.hodCse);

  const rows = historyFor(request.id).filter((h) => h.action === HISTORY_ACTIONS.SCAN);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].actor_role, ROLES.HOD);
  assert.equal(requestService.getRequestRow(request.id).status, STATUSES.SUBMITTED);
});

test('scan rejects unknown codes and empty input', () => {
  expectHttpError(() => requestService.scanRequestForStaff('', A.clerk), 400, /scan a qr/i);
  expectHttpError(() => requestService.scanRequestForStaff('not-a-real-code-1234567890', A.clerk), 404);
  expectHttpError(() => requestService.scanRequestForStaff('CERT-1999-9999', A.clerk), 404);
  expectHttpError(() => requestService.scanRequestForStaff('999999', A.clerk), 404);
});

// ---------------------------------------------------------------------------
// Public verification lookup + admin reporting helpers
// ---------------------------------------------------------------------------

test('public verification works only with the full random token', () => {
  const request = newRequest(A.student3);
  const found = requestService.getPublicRequestByToken(request.qr_token);
  assert.equal(found.id, request.id);

  assert.equal(requestService.getPublicRequestByToken('short'), null);
  assert.equal(requestService.getPublicRequestByToken(request.request_no), null);
  assert.equal(requestService.getPublicRequestByToken(String(request.id)), null);
  assert.equal(requestService.getPublicRequestByToken('A'.repeat(43)), null);
  assert.equal(requestService.getPublicRequestByToken(''), null);
  assert.equal(requestService.getPublicRequestByToken(`${request.qr_token}?x=1`), null);
});

test('admin counts and desk wait averages are derived from the database', () => {
  const counts = requestService.getAdminCounts();
  const rows = db.prepare('SELECT status, COUNT(*) AS c FROM certificate_requests GROUP BY status').all();
  const byStatus = {};
  for (const row of rows) byStatus[row.status] = Number(row.c);
  assert.equal(counts.total, rows.reduce((sum, row) => sum + Number(row.c), 0));
  assert.equal(counts.ready, byStatus.PRINCIPAL_APPROVED || 0);
  assert.equal(counts.rejected, byStatus.REJECTED || 0);
  assert.equal(counts.collected, byStatus.COLLECTED || 0);

  const averages = requestService.getDeskWaitAverages();
  assert.deepEqual(averages.map((item) => item.key), ['clerk', 'hod', 'principal']);
  for (const item of averages) {
    assert.equal(typeof item.hours, 'number');
    assert.ok(item.hours >= 0);
  }
});

test('stuck requests list holder + days waiting and respects STUCK_DAYS', () => {
  const now = new Date();
  const fresh = newRequest(A.student2);

  // Fresh request is not stuck.
  assert.ok(!requestService.getStuckRequests(now).some((r) => r.id === fresh.id));

  reminderService.makeRequestLookOld(fresh.id, { now, days: 3 });
  const stuck = requestService.getStuckRequests(new Date());
  const found = stuck.find((r) => r.id === fresh.id);
  assert.ok(found, '3-day-old SUBMITTED request should be listed as stuck');
  assert.match(found.holder, /Clerk/);
  assert.ok(found.daysWaiting >= 3);

  // Terminal requests cannot be backdated.
  const closed = newRequest(A.student2);
  act(closed, A.clerk, 'REJECT', { reason: 'Testing closed' });
  expectHttpError(() => reminderService.makeRequestLookOld(closed.id, { now }), 400, /active requests/i);
});

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

test('CSV export escapes quotes, newlines and formula prefixes', () => {
  const csv = toCsv(
    ['Name', 'Note'],
    [
      ['=SUM(A1)', 'hello, "world"'],
      ['+1', 'line1\nline2'],
    ]
  );

  assert.match(csv, /^Name,Note\r\n/);
  assert.ok(csv.includes("'=SUM(A1)"));
  assert.ok(csv.includes('"hello, ""world"""'));
  assert.ok(csv.includes("'+1"));
  assert.ok(csv.includes('"line1\nline2"'));
});

test('timestamps are formatted in Indian Standard Time', () => {
  // 10:30 UTC = 16:00 IST
  const formatted = formatIST('2026-12-24T10:30:00.000Z');
  assert.match(formatted, /24 Dec 2026/);
  assert.match(formatted, /04:00\s*PM/i);
});
