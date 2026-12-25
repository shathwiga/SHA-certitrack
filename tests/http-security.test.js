// HTTP-level tests: auth, CSRF, role isolation, full workflow, admin tools, reminders, privacy.
// Starts the real Express app on a random port with a temporary SQLite database.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'certitrack-http-'));
process.env.DB_PATH = path.join(tmpDir, 'http.db');
process.env.SESSION_SECRET = 'http-test-session-secret-0123456789';
process.env.PUBLIC_URL = 'https://certitrack.example.test';
process.env.COOKIE_SECURE = 'auto';
process.env.STUCK_DAYS = '3';
process.env.NODE_ENV = 'test';

const { db, initializeDatabase } = require('../src/db/connection');
const { seedTestData } = require('./seedTestData');

let seeded;
let server;
let baseUrl;
let app;

const session = {};
let requestId;
let requestNo;
let qrToken;
let otherRequestId;
let otherRequestNo;

// ---------------------------------------------------------------------------
// Tiny HTTP client with a cookie jar
// ---------------------------------------------------------------------------

function createClient() {
  const cookies = new Map();

  const client = {
    cookies,
    lastSetCookies: [],
    async send(pathname, options = {}) {
      const method = options.method || 'GET';
      const headers = Object.assign({}, options.headers || {});
      if (cookies.size) {
        headers.Cookie = Array.from(cookies.entries())
          .map(([name, value]) => `${name}=${value}`)
          .join('; ');
      }

      let body;
      if (Object.prototype.hasOwnProperty.call(options, 'form')) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/x-www-form-urlencoded';
        body = new URLSearchParams(options.form).toString();
      } else if (Object.prototype.hasOwnProperty.call(options, 'json')) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        body = JSON.stringify(options.json);
      } else if (Object.prototype.hasOwnProperty.call(options, 'raw')) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/x-www-form-urlencoded';
        body = options.raw;
      }

      const res = await fetch(baseUrl + pathname, { method, headers, body, redirect: 'manual' });
      const setCookies =
        typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      client.lastSetCookies = setCookies;

      for (const cookie of setCookies) {
        const pair = cookie.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq === -1) continue;
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        const expired =
          value === '' ||
          /max-age=0\b/i.test(cookie) ||
          /expires=thu, 01 jan 1970/i.test(cookie);
        if (expired) cookies.delete(name);
        else cookies.set(name, value);
      }

      const text = await res.text();
      return {
        status: res.status,
        headers: res.headers,
        text,
        location: res.headers.get('location') || '',
        setCookies,
      };
    },
  };

  client.get = (pathname, options) =>
    client.send(pathname, Object.assign({}, options, { method: 'GET' }));
  client.post = (pathname, form, options) =>
    client.send(pathname, Object.assign({}, options, { method: 'POST', form }));
  client.postJson = (pathname, json, options) =>
    client.send(pathname, Object.assign({}, options, { method: 'POST', json }));
  return client;
}

function extractCsrf(html) {
  const match = /name="_csrf" value="([^"]+)"/.exec(html);
  assert.ok(match, 'Expected a hidden _csrf input in the page');
  return match[1];
}

function jsonHeaders(extra = {}) {
  return Object.assign({ Accept: 'application/json' }, extra);
}

async function loginAs(email, password, expectedPath) {
  const client = createClient();
  const loginPage = await client.get('/login');
  assert.equal(loginPage.status, 200);
  const token = extractCsrf(loginPage.text);
  const loginRes = await client.post('/login', { _csrf: token, email, password });
  assert.equal(loginRes.status, 302, `Login failed for ${email}: status ${loginRes.status}`);
  assert.equal(loginRes.location, expectedPath, `Wrong landing page for ${email}`);
  const home = await client.get(expectedPath);
  assert.equal(home.status, 200, `Expected dashboard 200 for ${email}, got ${home.status}`);
  return { client, csrf: extractCsrf(home.text), home, loginRes };
}

async function getStudentStatus(id, studentClient) {
  const res = await studentClient.get(`/student/requests/${id}/status`, {
    headers: jsonHeaders(),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/json/);
  return JSON.parse(res.text);
}

function notificationsFor(requestIdValue, type) {
  return db
    .prepare('SELECT * FROM notifications WHERE request_id = ? AND type = ? ORDER BY id')
    .all(requestIdValue, type);
}

before(async () => {
  initializeDatabase();
  seeded = seedTestData();
  app = require('../src/app');
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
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

// ---------------------------------------------------------------------------
// 1. Guest pages, security headers, vendor assets
// ---------------------------------------------------------------------------

test('guest pages load and unknown URLs return a friendly 404', async () => {
  const client = createClient();

  const home = await client.get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /SHA CertiTrack/);

  // Security headers
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('referrer-policy'), 'same-origin');
  assert.equal(home.headers.get('x-powered-by'), null);
  const csp = home.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'CSP must not allow inline scripts');
  assert.match(home.headers.get('permissions-policy') || '', /camera=\(self\)/);

  for (const asset of [
    '/vendor/bootstrap/css/bootstrap.min.css',
    '/vendor/bootstrap/js/bootstrap.bundle.min.js',
    '/vendor/chart.js/chart.umd.min.js',
    '/vendor/html5-qrcode/html5-qrcode.min.js',
    '/css/style.css',
    '/js/app.js',
    '/js/tracking.js',
    '/js/scanner.js',
    '/js/public-scanner.js',
    '/js/charts.js',
    '/js/print.js',
  ]) {
    const res = await client.get(asset);
    assert.equal(res.status, 200, `Asset ${asset} should be served locally`);
  }

  const missing = await client.get('/this-page-does-not-exist');
  assert.equal(missing.status, 404);
  assert.match(missing.text, /Page Not Found/);

  const login = await client.get('/login');
  assert.equal(login.status, 200);
  assert.match(login.text, /Login to SHA CertiTrack/);

  const register = await client.get('/register');
  assert.equal(register.status, 200);
  assert.match(register.text, /Create your student account/);

  const publicScan = await client.get('/scan');
  assert.equal(publicScan.status, 200);
  assert.match(publicScan.text, /Scan a Certificate QR Pass/);
  assert.match(publicScan.text, /\/vendor\/html5-qrcode\/html5-qrcode\.min\.js/);
});

test('protected pages redirect guests to login', async () => {
  const client = createClient();
  for (const protectedPath of [
    '/student/dashboard',
    '/student/requests/new',
    '/mentor/dashboard',
    '/mentor/scan',
    '/hod/dashboard',
    '/ad/dashboard',
    '/dean/dashboard',
    '/admin/dashboard',
    '/admin/staff',
    '/notifications',
  ]) {
    const res = await client.get(protectedPath);
    assert.equal(res.status, 302, `${protectedPath} should redirect guests`);
    assert.equal(res.location, '/login');
  }
});

// ---------------------------------------------------------------------------
// 2. CSRF + login for every role
// ---------------------------------------------------------------------------

test('login form rejects missing/wrong CSRF and bad credentials', async () => {
  const client = createClient();
  const loginPage = await client.get('/login');
  const token = extractCsrf(loginPage.text);

  const noCsrf = await client.post('/login', {
    email: 'student1@test.local',
    password: 'StudentPass1',
  });
  assert.equal(noCsrf.status, 403);
  assert.match(noCsrf.text, /CSRF/i);

  const badCsrf = await client.post('/login', {
    _csrf: 'wrong-token',
    email: 'student1@test.local',
    password: 'StudentPass1',
  });
  assert.equal(badCsrf.status, 403);
  assert.match(badCsrf.text, /CSRF/i);

  const wrongPassword = await client.post('/login', {
    _csrf: token,
    email: 'student1@test.local',
    password: 'WrongPassword1',
  });
  assert.equal(wrongPassword.status, 401);
  assert.match(wrongPassword.text, /Invalid email or password/);

  const empty = await client.post('/login', { _csrf: token, email: '', password: '' });
  assert.equal(empty.status, 400);
  assert.match(empty.text, /Please enter your email and password/);

  // Still not logged in.
  const dashboard = await client.get('/student/dashboard');
  assert.equal(dashboard.status, 302);
  assert.equal(dashboard.location, '/login');
});

test('every role can login and lands on its own dashboard with safe session cookies', async () => {
  session.student1 = await loginAs('student1@test.local', 'StudentPass1', '/student/dashboard');
  session.student2 = await loginAs('student2@test.local', 'StudentPass1', '/student/dashboard');
  session.student3 = await loginAs('student3@test.local', 'StudentPass1', '/student/dashboard');
  session.mentor = await loginAs('mentor@test.local', 'MentorPass1', '/mentor/dashboard');
  session.hodCse = await loginAs('hod.cse@test.local', 'HodCsePass1', '/hod/dashboard');
  session.hodEce = await loginAs('hod.ece@test.local', 'HodEcePass1', '/hod/dashboard');
  session.ad = await loginAs('ad@test.local', 'AdPass1', '/ad/dashboard');
  session.dean = await loginAs('dean@test.local', 'DeanPass1', '/dean/dashboard');
  session.admin = await loginAs('admin@test.local', 'AdminPass1', '/admin/dashboard');

  // SESSION cookie flags on HTTP (auto mode -> not Secure on plain HTTP, but HttpOnly etc.).
  const sidCookies = session.student1.loginRes.setCookies.filter((c) =>
    c.startsWith('certitrack.sid=')
  );
  assert.ok(sidCookies.length >= 1, 'login must set the session cookie');
  const cookieText = sidCookies.join('\n');
  assert.match(cookieText, /HttpOnly/i);
  assert.match(cookieText, /SameSite=Lax/i);
  assert.match(cookieText, /Expires=/);
  assert.ok(!/;\s*Secure\b/i.test(cookieText), 'Cookie must not be Secure on plain HTTP');
  assert.match(session.student1.home.text, /Hello, Test Student One/);
  assert.match(session.hodCse.home.text, /CSE/);
  assert.match(session.mentor.home.text, /Requests waiting at the Mentor desk/);
  assert.match(session.ad.home.text, /Requests waiting for AD approval/);
  assert.match(session.dean.home.text, /Requests waiting for Dean approval/);
});

// ---------------------------------------------------------------------------
// 3. Cross-role access
// ---------------------------------------------------------------------------

test('each role is blocked from every other role pages', async () => {
  const matrix = {
    student1: {
      allowed: ['/student/dashboard', '/student/requests/new', '/notifications', '/scan'],
      forbidden: ['/mentor/dashboard', '/mentor/scan', '/hod/dashboard', '/ad/dashboard', '/dean/dashboard', '/admin/dashboard', '/admin/staff', '/admin/requests.csv'],
    },
    mentor: {
      allowed: ['/mentor/dashboard', '/mentor/scan', '/notifications'],
      forbidden: ['/student/dashboard', '/student/requests/new', '/hod/dashboard', '/ad/dashboard', '/dean/dashboard', '/admin/dashboard', '/admin/staff'],
    },
    hodCse: {
      allowed: ['/hod/dashboard', '/hod/scan', '/notifications'],
      forbidden: ['/student/dashboard', '/mentor/dashboard', '/mentor/scan', '/ad/dashboard', '/dean/dashboard', '/admin/dashboard', '/admin/staff'],
    },
    ad: {
      allowed: ['/ad/dashboard', '/ad/scan', '/notifications'],
      forbidden: ['/student/dashboard', '/mentor/dashboard', '/mentor/scan', '/hod/dashboard', '/dean/dashboard', '/admin/dashboard', '/admin/staff'],
    },
    dean: {
      allowed: ['/dean/dashboard', '/dean/scan', '/notifications'],
      forbidden: ['/student/dashboard', '/mentor/dashboard', '/hod/dashboard', '/ad/dashboard', '/admin/dashboard', '/admin/staff'],
    },
    admin: {
      allowed: ['/admin/dashboard', '/admin/staff', '/admin/staff/new', '/notifications'],
      forbidden: ['/student/dashboard', '/mentor/dashboard', '/hod/dashboard', '/ad/dashboard', '/dean/dashboard'],
    },
  };

  for (const [roleKey, rules] of Object.entries(matrix)) {
    const client = session[roleKey].client;
    for (const allowedPath of rules.allowed) {
      const res = await client.get(allowedPath);
      assert.equal(res.status, 200, `${roleKey} should be allowed ${allowedPath}`);
    }
    for (const forbiddenPath of rules.forbidden) {
      const res = await client.get(forbiddenPath);
      assert.equal(res.status, 403, `${roleKey} must get 403 on ${forbiddenPath}`);
      assert.match(res.text, /Forbidden/);
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Student self-registration
// ---------------------------------------------------------------------------

test('login session is stored in a signed cookie and cannot be tampered with', async () => {
  const s = await loginAs('student1@test.local', 'StudentPass1', '/student/dashboard');
  assert.ok(s.client.cookies.has('certitrack.session'), 'signed session data cookie expected');

  const value = s.client.cookies.get('certitrack.session');
  const dot = value.lastIndexOf('.');
  assert.ok(dot > 0, 'session cookie must have a signature');
  const replacement = value[dot + 1] === 'A' ? 'B' : 'A';
  s.client.cookies.set(
    'certitrack.session',
    value.slice(0, dot + 1) + replacement + value.slice(dot + 2)
  );

  const res = await s.client.get('/student/dashboard');
  assert.equal(res.status, 302);
  assert.equal(res.location, '/login');
});

test('student registration validates input, hashes password and new student can login', async () => {
  const client = createClient();
  const page = await client.get('/register');
  const token = extractCsrf(page.text);
  const valid = {
    _csrf: token,
    name: 'New Student',
    email: 'NEW.STUDENT@test.local',
    roll_no: 'cse23099',
    department_id: String(seeded.departments.cseId),
    password: 'NewStudent1',
    confirm_password: 'NewStudent1',
  };

  // Simulate losing the in-memory session (like a Vercel cold start) after the
  // form was opened. The signed CSRF cookie should still accept the form.
  client.cookies.delete('certitrack.sid');

  let res = await client.post('/register', Object.assign({}, valid, { name: '' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /Name must be between/);

  res = await client.post('/register', Object.assign({}, valid, { email: 'not-an-email' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /valid email/);

  res = await client.post('/register', Object.assign({}, valid, { password: 'abc', confirm_password: 'abc' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /at least 8 characters/);

  res = await client.post('/register', Object.assign({}, valid, { confirm_password: 'Different1' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /do not match/);

  res = await client.post('/register', Object.assign({}, valid, { department_id: '9999' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /valid department/);

  res = await client.post('/register', Object.assign({}, valid, { email: 'student1@test.local' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /already exists/);

  res = await client.post('/register', Object.assign({}, valid, { roll_no: 'CSE23001', email: 'other@test.local' }));
  assert.equal(res.status, 400);
  assert.match(res.text, /roll number is already registered/);

  res = await client.post('/register', valid);
  assert.equal(res.status, 302);
  assert.equal(res.location, '/login');

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get('new.student@test.local');
  assert.ok(row, 'new student should be stored with lowercase email');
  assert.equal(row.roll_no, 'CSE23099');
  assert.equal(row.role, 'student');
  assert.equal(row.department_id, seeded.departments.cseId);
  assert.notEqual(row.password_hash, 'NewStudent1');
  assert.match(row.password_hash, /^\$2[aby]\$/);

  const newSession = await loginAs('new.student@test.local', 'NewStudent1', '/student/dashboard');
  assert.match(newSession.home.text, /New Student/);
  assert.match(newSession.home.text, /CSE23099/);
  assert.match(newSession.home.text, /No requests yet/);
});

// ---------------------------------------------------------------------------
// 5. Student request + QR slip + live status JSON + isolation
// ---------------------------------------------------------------------------

test('student submits a request, gets A4 QR slip, live timeline page and status JSON', async () => {
  const s = session.student1;

  const newPage = await s.client.get('/student/requests/new');
  assert.equal(newPage.status, 200);
  assert.match(newPage.text, /New Certificate Request/);
  assert.match(newPage.text, /10th Standard Certificate \(SSLC\)/);
  assert.match(newPage.text, /11th Standard Certificate/);
  assert.match(newPage.text, /12th Standard Certificate \(HSC\)/);
  assert.match(newPage.text, /Diploma Certificate/);
  assert.match(newPage.text, /Attendance Certificate/);
  assert.match(newPage.text, /Internship Certificate/);
  for (const removed of [
    /Conduct Certificate/,
    /Character Certificate/,
    /Migration Certificate/,
    /Provisional Certificate/,
    /Consolidated Marksheet/,
    /Study Certificate/,
    /Medium of Instruction/,
    /No Objection Certificate/,
    /Duplicate Certificate/,
  ]) {
    assert.doesNotMatch(newPage.text, removed);
  }

  let res = await s.client.post('/student/requests', {
    _csrf: s.csrf,
    certificate_type: 'BONAFIDE',
    purpose: '   ',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /Please enter the reason/);

  res = await s.client.post('/student/requests', {
    _csrf: s.csrf,
    certificate_type: 'FAKE_TYPE',
    purpose: 'Some reason',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /valid certificate type/);

  res = await s.client.post('/student/requests', {
    certificate_type: 'BONAFIDE',
    purpose: 'Some reason',
  });
  assert.equal(res.status, 403);
  assert.match(res.text, /CSRF/i);

  res = await s.client.post('/student/requests', {
    _csrf: s.csrf,
    certificate_type: 'BONAFIDE',
    purpose: 'Needed for bank education loan',
  });
  assert.equal(res.status, 302);
  const slipMatch = /^\/student\/requests\/(\d+)\/slip$/.exec(res.location);
  assert.ok(slipMatch, `Unexpected redirect after submitting: ${res.location}`);
  requestId = Number(slipMatch[1]);

  // A4 slip
  const slip = await s.client.get(`/student/requests/${requestId}/slip`);
  assert.equal(slip.status, 200);
  assert.match(slip.text, /Certificate Request Slip/);
  assert.match(slip.text, /Test Student One/);
  assert.match(slip.text, /CSE23001/);
  assert.match(slip.text, /Bonafide Certificate/);
  assert.match(slip.text, /Needed for bank education loan/);
  assert.match(slip.text, /data:image\/png;base64,/);
  assert.match(slip.text, /data-print/);

  const noMatch = /(CERT-\d{4}-\d{4,})/.exec(slip.text);
  assert.ok(noMatch, 'Request number should appear on the slip');
  requestNo = noMatch[1];

  const urlRegex = new RegExp(
    `${process.env.PUBLIC_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/scan\\/([A-Za-z0-9_-]+)`
  );
  const urlMatch = urlRegex.exec(slip.text);
  assert.ok(urlMatch, 'Slip should contain PUBLIC_URL + /scan/<token>');
  qrToken = urlMatch[1];
  assert.match(qrToken, /^[A-Za-z0-9_-]{43}$/);

  // Request tracking page
  const detail = await s.client.get(`/student/requests/${requestId}`);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /Live Status Timeline/);
  assert.match(detail.text, /Auto-refreshes every 5 seconds/);
  assert.match(detail.text, new RegExp(`data-status-url="/student/requests/${requestId}/status"`));
  for (const label of ['Mentor', 'HOD', 'AD', 'Dean', 'Ready', 'Collected']) {
    assert.match(detail.text, new RegExp(label));
  }
  assert.match(detail.text, /ct-tl-step is-pending/);
  assert.match(detail.text, /data-initial-terminal="false"/);
  assert.match(detail.text, /\/js\/tracking\.js/);
  assert.ok(!detail.text.includes('ct-tl-step is-done'), 'No stage should be done yet');

  // Live status JSON
  const status = await getStudentStatus(requestId, s.client);
  assert.equal(status.status, 'SUBMITTED');
  assert.equal(status.statusLabel, 'Submitted');
  assert.equal(status.readyMessage, null);
  assert.equal(status.isTerminal, false);
  assert.equal(status.requestNo, requestNo);
  assert.deepEqual(
    status.timeline.map((n) => n.key),
    ['mentor', 'hod', 'ad', 'dean', 'ready', 'collected']
  );
  assert.ok(status.timeline.every((n) => n.state === 'pending'));

  // Dashboard shows the request
  const dashboard = await s.client.get('/student/dashboard');
  assert.match(dashboard.text, new RegExp(requestNo));
  assert.ok(!dashboard.text.includes('No requests yet'));
});

test('student data isolation: other students get 404 and never see the request', async () => {
  const other = session.student2.client;

  for (const pathname of [
    `/student/requests/${requestId}`,
    `/student/requests/${requestId}/slip`,
  ]) {
    const res = await other.get(pathname);
    assert.equal(res.status, 404, `Other student must get 404 for ${pathname}`);
  }

  const statusRes = await other.get(`/student/requests/${requestId}/status`, {
    headers: jsonHeaders(),
  });
  assert.equal(statusRes.status, 404);
  const parsed = JSON.parse(statusRes.text);
  assert.match(parsed.error, /not found/i);
  assert.equal(parsed.status, undefined);

  const dashboard = await other.get('/student/dashboard');
  assert.equal(dashboard.status, 200);
  assert.ok(!dashboard.text.includes(requestNo), 'Other student dashboard must not list this request');

  // Non-numeric ids are treated as not found, not 500.
  const bad = await session.student1.client.get('/student/requests/abc');
  assert.equal(bad.status, 404);
  const missing = await session.student1.client.get('/student/requests/999999/status', {
    headers: jsonHeaders(),
  });
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// 6. Public QR verification
// ---------------------------------------------------------------------------

test('public /scan/:token shows live status without login and invalid tokens show 404', async () => {
  const guest = createClient();

  const valid = await guest.get(`/scan/${qrToken}`);
  assert.equal(valid.status, 200);
  assert.match(valid.text, /QR Verified/);
  assert.match(valid.text, new RegExp(requestNo));
  assert.match(valid.text, /Test Student One/);
  assert.match(valid.text, /CSE23001/);
  assert.match(valid.text, /CSE - Computer Science and Engineering/);
  assert.match(valid.text, /Bonafide Certificate/);
  assert.match(valid.text, /Submitted/);
  assert.ok(!valid.text.includes('student1@test.local'), 'Public page must not show email');
  assert.ok(!valid.text.includes('Needed for bank education loan'), 'Public page must not show purpose');

  const invalid = await guest.get(`/scan/${'A'.repeat(43)}`);
  assert.equal(invalid.status, 404);
  assert.match(invalid.text, /Invalid or unknown QR code/);

  const tooShort = await guest.get('/scan/abc');
  assert.equal(tooShort.status, 404);
  assert.match(tooShort.text, /Invalid or unknown QR code/);

  // Manual token box on /scan
  const manual = await guest.get(`/scan?token=${encodeURIComponent(qrToken)}`);
  assert.equal(manual.status, 302);
  assert.equal(manual.location, `/scan/${qrToken}`);

  const manualBad = await guest.get('/scan?token=bad');
  assert.equal(manualBad.status, 404);
  assert.match(manualBad.text, /Invalid or unknown QR code/);
});

// ---------------------------------------------------------------------------
// 7. Staff workflow
// ---------------------------------------------------------------------------

test('wrong roles and CSRF are blocked at SUBMITTED; mentor approval moves to MENTOR_APPROVED', async () => {
  const statusBefore = await getStudentStatus(requestId, session.student1.client);
  assert.equal(statusBefore.status, 'SUBMITTED');

  // Wrong roles with their own valid CSRF tokens
  let res = await session.hodCse.client.post(`/hod/requests/${requestId}/approve`, {
    _csrf: session.hodCse.csrf,
  });
  assert.equal(res.status, 403);

  res = await session.ad.client.post(`/ad/requests/${requestId}/approve`, {
    _csrf: session.ad.csrf,
  });
  assert.equal(res.status, 403);

  res = await session.dean.client.post(`/dean/requests/${requestId}/approve`, {
    _csrf: session.dean.csrf,
  });
  assert.equal(res.status, 403);

  // Admin cannot use staff routes at all.
  res = await session.admin.client.post(`/mentor/requests/${requestId}/approve`, {
    _csrf: session.admin.csrf,
  });
  assert.equal(res.status, 403);

  // Mentor without CSRF token
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/approve`, {});
  assert.equal(res.status, 403);
  assert.match(res.text, /CSRF/i);

  // HOD from another department also blocked even for viewing
  res = await session.hodEce.client.get(`/hod/requests/${requestId}`);
  assert.equal(res.status, 403);

  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'SUBMITTED');
  assert.equal(
    db.prepare('SELECT COUNT(*) AS c FROM request_history WHERE request_id = ?').get(requestId).c,
    1
  );

  // Mentor approves
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/approve`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/mentor/requests/${requestId}`);

  const afterMentor = await session.mentor.client.get(`/mentor/requests/${requestId}`);
  assert.equal(afterMentor.status, 200);
  assert.match(afterMentor.text, /Mentor Approved/);
  assert.match(afterMentor.text, /Waiting for HOD action at this stage/);
  assert.match(afterMentor.text, /Approved/);

  // Mentor cannot approve twice (double approval)
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/approve`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 403);
  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'MENTOR_APPROVED');
});

test('HOD validates rejection reason, approves own department only, AD and Dean move it to Ready', async () => {
  // HOD from another department cannot approve or view.
  let res = await session.hodEce.client.post(`/hod/requests/${requestId}/approve`, {
    _csrf: session.hodEce.csrf,
  });
  assert.equal(res.status, 403);
  res = await session.hodEce.client.get(`/hod/requests/${requestId}`);
  assert.equal(res.status, 403);

  // HOD CSE sees the review page with actions
  const review = await session.hodCse.client.get(`/hod/requests/${requestId}`);
  assert.equal(review.status, 200);
  assert.match(review.text, /send to AD/);
  assert.match(review.text, /Reject Request/);
  assert.match(review.text, /Mentor Approved/);

  // Empty / whitespace rejection reason is rejected, status unchanged.
  res = await session.hodCse.client.post(`/hod/requests/${requestId}/reject`, {
    _csrf: session.hodCse.csrf,
    reason: '   ',
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/hod/requests/${requestId}`);
  const reviewAgain = await session.hodCse.client.get(`/hod/requests/${requestId}`);
  assert.match(reviewAgain.text, /Rejection reason is required/);
  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'MENTOR_APPROVED');

  // Mentor cannot skip ahead while it waits for HOD.
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/approve`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 403);

  // HOD approves
  res = await session.hodCse.client.post(`/hod/requests/${requestId}/approve`, {
    _csrf: session.hodCse.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/hod/requests/${requestId}`);
  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'HOD_APPROVED');

  // HOD cannot approve twice; AD dashboard lists the request.
  res = await session.hodCse.client.post(`/hod/requests/${requestId}/approve`, {
    _csrf: session.hodCse.csrf,
  });
  assert.equal(res.status, 403);

  const adHome = await session.ad.client.get('/ad/dashboard');
  assert.match(adHome.text, new RegExp(requestNo));

  const adReview = await session.ad.client.get(`/ad/requests/${requestId}`);
  assert.equal(adReview.status, 200);
  assert.match(adReview.text, /send to Dean/);

  // AD approves -> AD_APPROVED
  res = await session.ad.client.post(`/ad/requests/${requestId}/approve`, {
    _csrf: session.ad.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/ad/requests/${requestId}`);

  // AD cannot approve twice at the next stage.
  res = await session.ad.client.post(`/ad/requests/${requestId}/approve`, {
    _csrf: session.ad.csrf,
  });
  assert.equal(res.status, 403);

  // Dean dashboard shows the request and the review page has the final action.
  const deanHome = await session.dean.client.get('/dean/dashboard');
  assert.match(deanHome.text, new RegExp(requestNo));
  const deanReview = await session.dean.client.get(`/dean/requests/${requestId}`);
  assert.equal(deanReview.status, 200);
  assert.match(deanReview.text, /mark Ready/);

  // Dean approves -> Ready
  res = await session.dean.client.post(`/dean/requests/${requestId}/approve`, {
    _csrf: session.dean.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/dean/requests/${requestId}`);

  // Double approval by Dean -> 409 Conflict, not a duplicate stage move.
  res = await session.dean.client.post(`/dean/requests/${requestId}/approve`, {
    _csrf: session.dean.csrf,
  });
  assert.equal(res.status, 409);
  assert.match(res.text, /already approved/i);

  // Mentor cannot reject at Ready either.
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/reject`, {
    _csrf: session.mentor.csrf,
    reason: 'No longer needed',
  });
  assert.equal(res.status, 409);

  const status = await getStudentStatus(requestId, session.student1.client);
  assert.equal(status.status, 'DEAN_APPROVED');
  assert.equal(status.statusLabel, 'Ready');
  assert.equal(status.readyMessage, 'Your certificate is ready. Please come and collect it.');
  assert.equal(status.isTerminal, false);
  assert.equal(status.timeline.find((n) => n.key === 'ready').state, 'done');
  assert.equal(status.timeline.find((n) => n.key === 'collected').state, 'pending');

  const stages = db
    .prepare(
      "SELECT action, from_status, to_status, actor_role FROM request_history WHERE request_id = ? AND action <> 'SCAN' ORDER BY id"
    )
    .all(requestId);
  assert.deepEqual(
    stages.map((row) => `${row.action}:${row.from_status || '-'}->${row.to_status}:${row.actor_role}`),
    [
      'SUBMIT:-->SUBMITTED:student',
      'APPROVE:SUBMITTED->MENTOR_APPROVED:mentor',
      'APPROVE:MENTOR_APPROVED->HOD_APPROVED:hod',
      'APPROVE:HOD_APPROVED->AD_APPROVED:ad',
      'APPROVE:AD_APPROVED->DEAN_APPROVED:dean',
    ]
  );
});

test('student page, bell and notifications show the exact Ready message', async () => {
  const s = session.student1;
  const detail = await s.client.get(`/student/requests/${requestId}`);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /Your certificate is ready\. Please come and collect it\./);
  assert.match(detail.text, /Your certificate is Ready!/);
  assert.match(detail.text, /data-initial-terminal="false"/);

  const notifications = await s.client.get('/notifications');
  assert.equal(notifications.status, 200);
  assert.match(notifications.text, /Certificate is Ready/);
  assert.match(notifications.text, /Your certificate is ready\. Please come and collect it\./);
  assert.match(notifications.text, /Moved to HOD/);
  assert.match(notifications.text, /Moved to AD/);
  assert.match(notifications.text, /Moved to Dean/);

  const dashboard = await s.client.get('/student/dashboard');
  const bell = /Notifications, (\d+) unread/.exec(dashboard.text);
  assert.ok(bell, 'Bell unread count should be rendered');
  assert.ok(Number(bell[1]) >= 4, 'Student should have at least 4 unread notifications');

  // DB notification for Ready has the exact message
  const readyNote = db
    .prepare("SELECT * FROM notifications WHERE request_id = ? AND title = 'Certificate is Ready'")
    .get(requestId);
  assert.ok(readyNote);
  assert.equal(readyNote.message, 'Your certificate is ready. Please come and collect it.');
  assert.equal(readyNote.user_id, seeded.accounts.student1.id);
});

// ---------------------------------------------------------------------------
// 8. Staff QR scan + collection
// ---------------------------------------------------------------------------

test('staff scan page loads local html5-qrcode and scanning records a desk receipt', async () => {
  const mentor = session.mentor;

  const scanPage = await mentor.client.get('/mentor/scan');
  assert.equal(scanPage.status, 200);
  assert.match(scanPage.text, /Camera Scanner/);
  assert.match(scanPage.text, /Manual Entry/);
  assert.match(scanPage.text, /\/vendor\/html5-qrcode\/html5-qrcode\.min\.js/);
  assert.match(scanPage.text, /\/js\/scanner\.js/);
  assert.match(scanPage.text, /data-scan-url="\/mentor\/scan"/);
  assert.match(scanPage.text, /action="\/mentor\/scan"/);

  // Scanner fetch without CSRF header -> 403 JSON
  let res = await mentor.client.postJson(
    '/mentor/scan',
    { code: qrToken },
    { headers: jsonHeaders() }
  );
  assert.equal(res.status, 403);

  // Valid scan via JSON (what the camera scanner script sends)
  res = await mentor.client.postJson(
    '/mentor/scan',
    { code: `https://certitrack.example.test/scan/${qrToken}` },
    { headers: jsonHeaders({ 'X-CSRF-Token': mentor.csrf }) }
  );
  assert.equal(res.status, 200);
  const scanJson = JSON.parse(res.text);
  assert.equal(scanJson.ok, true);
  assert.equal(scanJson.redirect, `/mentor/requests/${requestId}`);

  // Scanning records the desk receipt but does NOT change the stage.
  const review = await mentor.client.get(`/mentor/requests/${requestId}`);
  assert.equal(review.status, 200);
  assert.match(review.text, /File reached desk/);
  assert.match(review.text, /File received at Mentor desk/);
  assert.match(review.text, /Mark as Collected/);
  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'DEAN_APPROVED');

  // Manual form scan (normal POST) works too
  res = await mentor.client.post('/mentor/scan', { _csrf: mentor.csrf, code: requestNo });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/mentor/requests/${requestId}`);

  // HOD from another department cannot scan/open this request.
  res = await session.hodEce.client.postJson(
    '/hod/scan',
    { code: qrToken },
    { headers: jsonHeaders({ 'X-CSRF-Token': session.hodEce.csrf }) }
  );
  assert.equal(res.status, 403);
  assert.match(JSON.parse(res.text).error, /own department/);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS c FROM request_history WHERE action = 'SCAN' AND actor_role = 'hod'").get().c,
    0
  );

  // Unknown QR code -> 404 JSON, no crash
  res = await mentor.client.postJson(
    '/mentor/scan',
    { code: 'CERT-1999-0001' },
    { headers: jsonHeaders({ 'X-CSRF-Token': mentor.csrf }) }
  );
  assert.equal(res.status, 404);
  assert.equal(JSON.parse(res.text).ok, false);

  // HOD CSE can scan the same CSE request.
  res = await session.hodCse.client.postJson(
    '/hod/scan',
    { code: qrToken },
    { headers: jsonHeaders({ 'X-CSRF-Token': session.hodCse.csrf }) }
  );
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.text).redirect, `/hod/requests/${requestId}`);
});

test('only mentor can mark Ready request Collected, and COLLECTED is final', async () => {
  // Wrong roles cannot collect.
  let res = await session.dean.client.post(`/dean/requests/${requestId}/collect`, {
    _csrf: session.dean.csrf,
  });
  assert.equal(res.status, 403);
  res = await session.admin.client.post(`/mentor/requests/${requestId}/collect`, {
    _csrf: session.admin.csrf,
  });
  assert.equal(res.status, 403);
  res = await session.ad.client.post(`/ad/requests/${requestId}/collect`, {
    _csrf: session.ad.csrf,
  });
  assert.equal(res.status, 403);
  res = await session.hodCse.client.post(`/hod/requests/${requestId}/collect`, {
    _csrf: session.hodCse.csrf,
  });
  assert.equal(res.status, 403);
  assert.equal((await getStudentStatus(requestId, session.student1.client)).status, 'DEAN_APPROVED');

  // Mentor collects
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/collect`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, `/mentor/requests/${requestId}`);

  const status = await getStudentStatus(requestId, session.student1.client);
  assert.equal(status.status, 'COLLECTED');
  assert.equal(status.statusLabel, 'Collected');
  assert.equal(status.isTerminal, true);
  assert.equal(status.readyMessage, null);
  assert.equal(status.timeline.find((n) => n.key === 'collected').state, 'done');

  const row = db.prepare('SELECT * FROM certificate_requests WHERE id = ?').get(requestId);
  assert.equal(row.status, 'COLLECTED');
  assert.equal(row.collected_by, seeded.accounts.mentor.id);
  assert.ok(row.collected_at);

  const detail = await session.mentor.client.get(`/mentor/requests/${requestId}`);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /Collected/);
  assert.match(detail.text, /already closed/i);

  // Terminal: double collect / late approve are conflicts.
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/collect`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 409);
  res = await session.mentor.client.post(`/mentor/requests/${requestId}/approve`, {
    _csrf: session.mentor.csrf,
  });
  assert.equal(res.status, 409);

  // Student page stops polling and public page shows Collected.
  const studentDetail = await session.student1.client.get(`/student/requests/${requestId}`);
  assert.match(studentDetail.text, /data-initial-terminal="true"/);
  assert.match(studentDetail.text, /Collected/);

  const guest = createClient();
  const publicPage = await guest.get(`/scan/${qrToken}`);
  assert.equal(publicPage.status, 200);
  assert.match(publicPage.text, /Collected/);
  assert.ok(!publicPage.text.includes('Not collected yet'));

  const collectedNote = db
    .prepare("SELECT * FROM notifications WHERE request_id = ? AND title = 'Certificate collected'")
    .get(requestId);
  assert.ok(collectedNote);
});

// ---------------------------------------------------------------------------
// 9. Admin dashboard, filters, CSV, read-only request view
// ---------------------------------------------------------------------------

test('admin dashboard shows counts/chart/stuck tools, filters, CSV export and read-only detail', async () => {
  const admin = session.admin;

  // Create a second request (student2, still SUBMITTED) to test filters.
  const s2 = session.student2;
  let res = await s2.client.post('/student/requests', {
    _csrf: s2.csrf,
    certificate_type: 'COURSE_COMPLETION',
    purpose: 'Filter test request',
  });
  assert.equal(res.status, 302);
  const match = /^\/student\/requests\/(\d+)\/slip$/.exec(res.location);
  assert.ok(match);
  otherRequestId = Number(match[1]);
  const slip = await s2.client.get(res.location);
  otherRequestNo = /(CERT-\d{4}-\d{4,})/.exec(slip.text)[1];
  assert.notEqual(otherRequestNo, requestNo);

  const dash = await admin.client.get('/admin/dashboard');
  assert.equal(dash.status, 200);
  for (const text of [
    'Total requests',
    'Pending',
    'Ready',
    'Rejected',
    'deskWaitChart',
    'data-labels=',
    'data-values=',
    'Run reminder check now',
    'Stuck Files',
    'All Certificate Requests',
    '/admin/requests.csv',
    'Mentor',
    'HOD',
    'AD',
    'Dean',
  ]) {
    assert.ok(dash.text.includes(text), `Admin dashboard should include "${text}"`);
  }
  assert.match(dash.text, /\/vendor\/chart\.js\/chart\.umd\.min\.js/);
  assert.match(dash.text, /\/js\/charts\.js/);
  assert.ok(dash.text.includes(requestNo), 'Dashboard should list the collected request');
  assert.ok(dash.text.includes(otherRequestNo), 'Dashboard should list the new request');
  assert.ok(!dash.text.includes('Approve &amp;'), 'Admin dashboard must not show approve actions');

  // Chart data is valid JSON numbers
  const valuesMatch = /data-values="([^"]+)"/.exec(dash.text);
  assert.ok(valuesMatch);
  const decodedValues = valuesMatch[1].replace(/&quot;|&#34;/g, '"');
  const parsedValues = JSON.parse(decodedValues);
  assert.equal(parsedValues.length, 4);
  assert.ok(parsedValues.every((value) => typeof value === 'number' && value >= 0));

  // Read-only request detail
  const detail = await admin.client.get(`/admin/requests/${requestId}`);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /Read-only admin view/);
  assert.match(detail.text, /cannot approve or reject/);
  assert.ok(detail.text.includes(requestNo));
  assert.match(detail.text, /File reached desk/);
  assert.ok(!detail.text.includes('Mark as Collected'));
  assert.ok(!detail.text.includes('Reject Request'));
  assert.ok(!detail.text.includes('/collect'));
  assert.ok(!detail.text.includes('/approve'));

  assert.equal((await admin.client.get('/admin/requests/999999')).status, 404);
  assert.equal((await admin.client.get('/admin/requests/abc')).status, 404);

  // Search + filters
  const search = await admin.client.get(`/admin/dashboard?q=${encodeURIComponent(otherRequestNo)}`);
  assert.equal(search.status, 200);
  assert.ok(search.text.includes(otherRequestNo));
  assert.ok(search.text.includes(`href="/admin/requests/${otherRequestId}"`));
  assert.ok(!search.text.includes(`href="/admin/requests/${requestId}"`), 'Search should exclude non-matching requests');

  const statusFilter = await admin.client.get('/admin/dashboard?status=SUBMITTED');
  assert.equal(statusFilter.status, 200);
  assert.ok(statusFilter.text.includes(`href="/admin/requests/${otherRequestId}"`));
  assert.ok(!statusFilter.text.includes(`href="/admin/requests/${requestId}"`));

  const collectedFilter = await admin.client.get('/admin/dashboard?status=COLLECTED');
  assert.equal(collectedFilter.status, 200);
  assert.ok(collectedFilter.text.includes(`href="/admin/requests/${requestId}"`));
  assert.ok(!collectedFilter.text.includes(`href="/admin/requests/${otherRequestId}"`));

  const typeFilter = await admin.client.get(
    `/admin/dashboard?type=COURSE_COMPLETION&department_id=${seeded.departments.cseId}`
  );
  assert.equal(typeFilter.status, 200);
  assert.ok(typeFilter.text.includes(`href="/admin/requests/${otherRequestId}"`));
  assert.ok(!typeFilter.text.includes(`href="/admin/requests/${requestId}"`));

  const weird = await admin.client.get(
    "/admin/dashboard?status=HACK&type=BAD&department_id=abc&q=%27%20OR%201%3D1--"
  );
  assert.equal(weird.status, 200);
  assert.ok(!weird.text.includes('SQLITE_ERROR'));

  // CSV export respects filters and is a download
  const csv = await admin.client.get('/admin/requests.csv?status=COLLECTED');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type') || '', /text\/csv/);
  assert.match(csv.headers.get('content-disposition') || '', /attachment; filename="certitrack-requests-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.match(csv.text, /Request No,Student Name,Roll No/);
  assert.ok(csv.text.includes(requestNo));
  assert.ok(!csv.text.includes(otherRequestNo));

  const csvAll = await admin.client.get('/admin/requests.csv');
  assert.equal(csvAll.status, 200);
  assert.ok(csvAll.text.includes(requestNo));
  assert.ok(csvAll.text.includes(otherRequestNo));

  // Students cannot export CSV
  const forbiddenCsv = await s2.client.get('/admin/requests.csv');
  assert.equal(forbiddenCsv.status, 403);
});

// ---------------------------------------------------------------------------
// 10. Admin staff management
// ---------------------------------------------------------------------------

test('admin can create, edit, disable and re-enable staff accounts with lockout safeguards', async () => {
  const admin = session.admin;
  const adminId = seeded.accounts.admin.id;
  const eceId = seeded.departments.eceId;

  const list = await admin.client.get('/admin/staff');
  assert.equal(list.status, 200);
  assert.match(list.text, /mentor@test\.local/);
  assert.match(list.text, /Test HOD CSE/);

  const form = await admin.client.get('/admin/staff/new');
  assert.equal(form.status, 200);
  assert.match(form.text, /Add Staff Account/);
  assert.match(form.text, /data-role-select/);
  assert.match(form.text, /data-dept-field/);

  // Validation
  let res = await admin.client.post('/admin/staff', { _csrf: admin.csrf });
  assert.equal(res.status, 400);
  assert.match(res.text, /Name must be between/);

  res = await admin.client.post('/admin/staff', {
    _csrf: admin.csrf,
    name: 'No Department HOD',
    email: 'nodept.hod@test.local',
    role: 'hod',
    department_id: '',
    password: 'HodPass123',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /HOD accounts must be assigned/);

  // Mentor accounts also need a valid department
  res = await admin.client.post('/admin/staff', {
    _csrf: admin.csrf,
    name: 'No Department Mentor',
    email: 'nodept.mentor@test.local',
    role: 'mentor',
    department_id: '',
    password: 'MentorPass123',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /Mentor accounts must be assigned/);

  // Assign a department to the existing Mentor through the Edit form
  res = await admin.client.post(`/admin/staff/${seeded.accounts.mentor.id}`, {
    _csrf: admin.csrf,
    name: 'Test Mentor',
    email: 'mentor@test.local',
    role: 'mentor',
    department_id: String(eceId),
    password: '',
  });
  assert.equal(res.status, 302);
  assert.equal(
    db.prepare('SELECT department_id FROM users WHERE id = ?').get(seeded.accounts.mentor.id)
      .department_id,
    eceId
  );
  const mentorList = await admin.client.get('/admin/staff');
  assert.match(mentorList.text, /ECE - Electronics and Communication Engineering/);

  // Student accounts are not staff-manageable
  res = await admin.client.get(`/admin/staff/${seeded.accounts.student1.id}/edit`);
  assert.equal(res.status, 404);

  // Create valid HOD (ECE) account
  res = await admin.client.post('/admin/staff', {
    _csrf: admin.csrf,
    name: 'Second ECE HOD',
    email: 'hod2@test.local',
    role: 'hod',
    department_id: String(eceId),
    password: 'HodTwoPass1',
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, '/admin/staff');

  const created = db.prepare('SELECT * FROM users WHERE email = ?').get('hod2@test.local');
  assert.ok(created);
  assert.equal(created.role, 'hod');
  assert.equal(created.department_id, eceId);
  assert.equal(created.is_active, 1);
  const staffId = created.id;

  // New staff can login
  let staffSession = await loginAs('hod2@test.local', 'HodTwoPass1', '/hod/dashboard');

  // Disable -> existing session is signed out on next request, login is blocked
  res = await admin.client.post(`/admin/staff/${staffId}/toggle`, { _csrf: admin.csrf });
  assert.equal(res.status, 302);
  assert.equal(db.prepare('SELECT is_active FROM users WHERE id = ?').get(staffId).is_active, 0);

  res = await staffSession.client.get('/hod/dashboard');
  assert.equal(res.status, 302);
  assert.equal(res.location, '/login');

  const blockedClient = createClient();
  const blockedLoginPage = await blockedClient.get('/login');
  res = await blockedClient.post('/login', {
    _csrf: extractCsrf(blockedLoginPage.text),
    email: 'hod2@test.local',
    password: 'HodTwoPass1',
  });
  assert.equal(res.status, 401);
  assert.match(res.text, /disabled/i);

  // Re-enable -> login works again
  res = await admin.client.post(`/admin/staff/${staffId}/toggle`, { _csrf: admin.csrf });
  assert.equal(res.status, 302);
  staffSession = await loginAs('hod2@test.local', 'HodTwoPass1', '/hod/dashboard');

  // Edit: change password, old password stops working
  res = await admin.client.post(`/admin/staff/${staffId}`, {
    _csrf: admin.csrf,
    name: 'Second ECE HOD',
    email: 'hod2@test.local',
    role: 'hod',
    department_id: String(eceId),
    password: 'NewHodPass2',
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, '/admin/staff');

  const oldPassClient = createClient();
  const oldPassPage = await oldPassClient.get('/login');
  res = await oldPassClient.post('/login', {
    _csrf: extractCsrf(oldPassPage.text),
    email: 'hod2@test.local',
    password: 'HodTwoPass1',
  });
  assert.equal(res.status, 401);

  // Edit without a new password keeps the current one
  res = await admin.client.post(`/admin/staff/${staffId}`, {
    _csrf: admin.csrf,
    name: 'Second ECE HOD Updated',
    email: 'hod2@test.local',
    role: 'hod',
    department_id: String(eceId),
    password: '',
  });
  assert.equal(res.status, 302);
  await loginAs('hod2@test.local', 'NewHodPass2', '/hod/dashboard');

  // Admin cannot disable their own account
  res = await admin.client.post(`/admin/staff/${adminId}/toggle`, { _csrf: admin.csrf });
  assert.equal(res.status, 302);
  const afterSelfDisable = await admin.client.get('/admin/staff');
  assert.match(afterSelfDisable.text, /You cannot disable your own account/);
  const adminRow = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId);
  assert.equal(adminRow.is_active, 1);
  assert.equal(adminRow.role, 'admin');

  // Admin cannot change their own admin role
  res = await admin.client.post(`/admin/staff/${adminId}`, {
    _csrf: admin.csrf,
    name: 'Test Admin',
    email: 'admin@test.local',
    role: 'mentor',
    department_id: '',
    password: '',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /cannot change your own admin role/);
  assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get(adminId).role, 'admin');
});

// ---------------------------------------------------------------------------
// 11. Reminder check via admin button + notifications security
// ---------------------------------------------------------------------------

test('admin can backdate a request and run reminder check; reminders go to mentor + admin once', async () => {
  const s1 = session.student1;
  const admin = session.admin;

  // Student1 creates a fresh TRANSFER_CERTIFICATE request.
  let res = await s1.client.post('/student/requests', {
    _csrf: s1.csrf,
    certificate_type: 'TRANSFER_CERTIFICATE',
    purpose: 'Reminder UI demo purpose',
  });
  assert.equal(res.status, 302);
  const match = /^\/student\/requests\/(\d+)\/slip$/.exec(res.location);
  const reminderRequestId = Number(match[1]);
  const slip = await s1.client.get(res.location);
  const reminderRequestNo = /(CERT-\d{4}-\d{4,})/.exec(slip.text)[1];

  // Non-admin cannot run reminders
  res = await session.mentor.client.post('/admin/reminders/run', { _csrf: session.mentor.csrf });
  assert.equal(res.status, 403);

  // Demo: make it look 4 days old (STUCK_DAYS + 1)
  res = await admin.client.post('/admin/demo/backdate', {
    _csrf: admin.csrf,
    request_id: String(reminderRequestId),
  });
  assert.equal(res.status, 302);
  const afterBackdate = await admin.client.get('/admin/dashboard');
  assert.match(afterBackdate.text, /now looks 4 days old/);
  assert.ok(afterBackdate.text.includes(reminderRequestNo));
  assert.match(afterBackdate.text, /Mentor/);

  assert.equal(notificationsFor(reminderRequestId, 'REMINDER').length, 0);

  // Run reminder check now
  res = await admin.client.post('/admin/reminders/run', { _csrf: admin.csrf });
  assert.equal(res.status, 302);
  const afterRun = await admin.client.get('/admin/dashboard');
  assert.match(afterRun.text, /Reminder check finished/);
  assert.match(afterRun.text, /1 stuck file\(s\)/);
  assert.match(afterRun.text, /2 notifications/);

  const reminders = notificationsFor(reminderRequestId, 'REMINDER');
  assert.equal(reminders.length, 2);
  assert.deepEqual(
    reminders.map((row) => row.user_id).sort((a, b) => a - b),
    [seeded.accounts.mentor.id, seeded.accounts.admin.id].sort((a, b) => a - b)
  );
  for (const row of reminders) {
    assert.match(row.title, new RegExp(reminderRequestNo));
    assert.match(row.message, /has not moved for 3\+ days/);
    assert.match(row.message, /Mentor/);
  }
  // Student, HOD, AD and Dean do not receive the reminder.
  const studentReminder = db
    .prepare("SELECT COUNT(*) AS c FROM notifications WHERE request_id = ? AND type = 'REMINDER' AND user_id = ?")
    .get(reminderRequestId, seeded.accounts.student1.id).c;
  assert.equal(studentReminder, 0);

  // Admin + mentor notification pages show it
  const adminNotes = await admin.client.get('/notifications');
  assert.equal(adminNotes.status, 200);
  assert.match(adminNotes.text, /Stuck file reminder/);
  assert.ok(adminNotes.text.includes(reminderRequestNo));

  const mentorNotes = await session.mentor.client.get('/notifications');
  assert.equal(mentorNotes.status, 200);
  assert.match(mentorNotes.text, /Stuck file reminder/);
  assert.ok(mentorNotes.text.includes(reminderRequestNo));

  // Running again immediately: deduped, no new notifications.
  res = await admin.client.post('/admin/reminders/run', { _csrf: admin.csrf });
  assert.equal(res.status, 302);
  const afterSecondRun = await admin.client.get('/admin/dashboard');
  assert.match(afterSecondRun.text, /0 reminder batch\(es\) sent/);
  assert.match(afterSecondRun.text, /1 skipped/);
  assert.equal(notificationsFor(reminderRequestId, 'REMINDER').length, 2);

  // Staff pending queue marks it as stuck
  const mentorHome = await session.mentor.client.get('/mentor/dashboard');
  assert.ok(mentorHome.text.includes(reminderRequestNo));
  assert.match(mentorHome.text, /Stuck/);
});

test('notifications are private: users cannot mark other users notifications as read', async () => {
  const studentNote = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY id LIMIT 1')
    .get(seeded.accounts.student1.id);
  assert.ok(studentNote, 'student1 should have at least one unread notification');

  // Admin tries to mark student1's notification as read -> 404, unchanged
  let res = await session.admin.client.post(`/notifications/${studentNote.id}/read`, {
    _csrf: session.admin.csrf,
  });
  assert.equal(res.status, 404);
  assert.equal(db.prepare('SELECT is_read FROM notifications WHERE id = ?').get(studentNote.id).is_read, 0);

  // Another student also blocked
  res = await session.student2.client.post(`/notifications/${studentNote.id}/read`, {
    _csrf: session.student2.csrf,
  });
  assert.equal(res.status, 404);
  assert.equal(db.prepare('SELECT is_read FROM notifications WHERE id = ?').get(studentNote.id).is_read, 0);

  // Owner can mark it as read
  res = await session.student1.client.post(`/notifications/${studentNote.id}/read`, {
    _csrf: session.student1.csrf,
  });
  assert.equal(res.status, 302);
  assert.equal(res.location, '/notifications');
  assert.equal(db.prepare('SELECT is_read FROM notifications WHERE id = ?').get(studentNote.id).is_read, 1);

  // Admin mark-all-read only touches admin notifications
  const studentUnreadBefore = db
    .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(seeded.accounts.student1.id).c;
  res = await session.admin.client.post('/notifications/read-all', { _csrf: session.admin.csrf });
  assert.equal(res.status, 302);
  const adminUnreadAfter = db
    .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(seeded.accounts.admin.id).c;
  const studentUnreadAfter = db
    .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(seeded.accounts.student1.id).c;
  assert.equal(adminUnreadAfter, 0);
  assert.equal(studentUnreadAfter, studentUnreadBefore);

  // Admin bell shows 0 unread now
  const adminHome = await session.admin.client.get('/admin/dashboard');
  assert.match(adminHome.text, /Notifications, 0 unread/);
});

// ---------------------------------------------------------------------------
// 12. Logout, oversized body, weird input
// ---------------------------------------------------------------------------

test('logout needs CSRF, destroys the session and clears the cookie', async () => {
  const client = await loginAs('student3@test.local', 'StudentPass1', '/student/dashboard');
  assert.equal((await client.client.get('/student/dashboard')).status, 200);

  let res = await client.client.post('/logout', {});
  assert.equal(res.status, 403);
  assert.match(res.text, /CSRF/i);

  res = await client.client.post('/logout', { _csrf: client.csrf });
  assert.equal(res.status, 302);
  assert.equal(res.location, '/login');
  assert.match(res.headers.get('set-cookie') || '', /certitrack\.sid=;.*Expires=Thu, 01 Jan 1970/i);
  assert.equal(client.client.cookies.has('certitrack.sid'), false, 'logout must clear the session cookie');

  const after = await client.client.get('/student/dashboard');
  assert.equal(after.status, 302);
  assert.equal(after.location, '/login');
});

test('oversized request bodies are rejected cleanly with 413', async () => {
  const client = createClient();
  const res = await client.send('/login', {
    method: 'POST',
    raw: `email=${'a'.repeat(30000)}&password=x`,
  });
  assert.equal(res.status, 413);
  assert.match(res.text, /Request Too Large|Request is too large/);
});

test('invalid ids and unknown routes never crash the app', async () => {
  const admin = session.admin;
  const res = await admin.client.get('/admin/requests/not-a-number');
  assert.equal(res.status, 404);

  const badStatus = await session.student1.client.get('/student/requests/1/status?x=1');
  assert.equal(badStatus.status, 200); // valid id 1 exists, query string ignored

  const unknown = await admin.client.get('/admin/unknown-page');
  assert.equal(unknown.status, 404);
  assert.match(unknown.text, /Page Not Found/);
});
