# SHA CertiTrack - Project Spec & Build Plan

> Single source of truth for this repository. Read this file fully before changing anything.

## How to Work With Me (IMPORTANT)

I am a complete beginner building a college mini project. Explain everything in simple Tanglish (Tamil written in English letters).

**Rule after every step:**

1. Tell me in Tanglish how to run and test that step.
2. Commit that step with git.
3. Stop. Do not start the next step until I say to continue.

Also:

- Build one step at a time from the Build Order below.
- Prefer simple, readable code over clever code. Add short comments only where they help a beginner.
- Do not use React, TypeScript, paid services, or CDNs. Keep the stack exactly as listed.
- Never trust only the UI for permissions. The backend service must enforce every role, department, and stage rule.
- Keep the app working after every step (`npm start` must run it), and update the Progress section in this file.

## Project Overview

**SHA CertiTrack** is a QR-based college certificate tracking system. A student submits a certificate request, and the request moves through clerk, HOD, and principal approval. Each request gets one random unguessable QR token. Scanning the QR opens a public verification page showing the live status. When the certificate is ready, the student shows the QR pass at the counter and the clerk marks it as collected.

## Tech Stack (fixed)

- Node.js LTS (this machine has Node 24.x) with built-in `node:sqlite` (`DatabaseSync`)
- Express + EJS (no layout package; use EJS partials)
- Bootstrap 5 (served locally from `node_modules` via `/vendor/bootstrap`)
- `express-session` (default MemoryStore is fine for a mini project; sessions reset on restart)
- `bcryptjs` for password hashing
- `qrcode` for generating QR images
- `html5-qrcode` for browser camera scanning
- `node-cron` for the daily reminder job
- `chart.js` for admin/principal dashboard charts
- Built-in Node modules: `node:sqlite`, `node:crypto`, `node:fs`, `node:path`
- No React, no TypeScript, no paid services, no external CDN. All frontend libraries are served locally.

## Roles

| Role | Purpose |
| --- | --- |
| `student` | Registers, submits certificate requests, tracks status, shows QR pass |
| `clerk` | Verifies and approves `SUBMITTED` requests; marks `PRINCIPAL_APPROVED` requests as `COLLECTED` via QR scan |
| `hod` | Approves/rejects `CLERK_APPROVED` requests **of their own department only** |
| `principal` | Approves/rejects `HOD_APPROVED` requests |
| `admin` | Manages users and departments, views all requests and reports, receives reminder alerts. **Does not approve requests.** |

## Certificate Types (fixed, 3)

- `BONAFIDE` - Bonafide Certificate
- `TRANSFER_CERTIFICATE` - Transfer Certificate (TC)
- `COURSE_COMPLETION` - Course Completion Certificate

## Workflow / State Machine

```
SUBMITTED -> CLERK_APPROVED -> HOD_APPROVED -> PRINCIPAL_APPROVED (shown as "Ready") -> COLLECTED
```

| Current status | Responsible role | Allowed actions | Next status |
| --- | --- | --- | --- |
| `SUBMITTED` | `clerk` | Approve | `CLERK_APPROVED` |
| `CLERK_APPROVED` | `hod` (request's department only) | Approve | `HOD_APPROVED` |
| `HOD_APPROVED` | `principal` | Approve | `PRINCIPAL_APPROVED` |
| `PRINCIPAL_APPROVED` | `clerk` | Mark collected (after QR scan) | `COLLECTED` |
| `SUBMITTED` | `clerk` | Reject with reason | `REJECTED` |
| `CLERK_APPROVED` | `hod` (request's department only) | Reject with reason | `REJECTED` |
| `HOD_APPROVED` | `principal` | Reject with reason | `REJECTED` |

- `COLLECTED` and `REJECTED` are terminal statuses. `REJECTED` is final; the student submits a fresh request if needed (default decision).
- Reject reason is mandatory (non-empty).
- Status label mapping for UI: `SUBMITTED` -> "Submitted", `CLERK_APPROVED` -> "Clerk Approved", `HOD_APPROVED` -> "HOD Approved", `PRINCIPAL_APPROVED` -> "Ready", `COLLECTED` -> "Collected", `REJECTED` -> "Rejected".

## Rules (must never be broken)

1. Each request has a unique random unguessable QR token: `crypto.randomBytes(32).toString('base64url')`. Token is separate from the request id.
2. Only the role responsible for the current stage can act. Enforce in `requestService`, not only by hiding buttons.
3. HOD sees only their own department: queue, dashboard counts, request detail/history, and actions. Enforce in every query and single-request access check.
4. Every stage action (`SUBMIT`, `APPROVE`, `REJECT`, `COLLECT`) is stored in `request_history` with actor (user), role snapshot, note/reason, and UTC time. Stage update + history insert + student notification happen in one SQLite transaction.
5. If a request does not move for 3 days (72 hours) in `SUBMITTED`, `CLERK_APPROVED`, or `HOD_APPROVED`, remind the responsible staff and all active admins. Default: in-app notification once per stalled stage, daily cron job, plus an admin "run check now" helper for demos.
6. Admin cannot approve or reject requests. Admin manages users/departments and can view everything.
7. QR verify page is public (no login) and looks up only by token. Invalid token shows a clear "not found" page.
8. All timestamps are stored as ISO 8601 UTC strings and formatted for display in the UI.

## Default Decisions (chosen unless the user changes them later)

- Collection is confirmed by a **clerk** scanning the student's QR pass at the counter (`PRINCIPAL_APPROVED` -> `COLLECTED`).
- Rejected requests are final; student creates a new request.
- Reminders are **in-app only** (no email), once per stalled stage, sent to responsible staff + all active admins. Cron runs daily at 9:00 AM (`0 9 * * *`); threshold 72 hours since `last_action_at`.
- Responsible staff for reminders: `SUBMITTED` -> all active clerks; `CLERK_APPROVED` -> active HODs of the request's department; `HOD_APPROVED` -> all active principals. If no HOD exists for a department, admins still receive the reminder.
- Students self-register (name, email, roll number, department, password). Admin creates all staff accounts. A default admin is created by the seed script.
- Request form has: certificate type + one `purpose` text box.
- Public verify page shows: student name, roll number, department, certificate type, current status, stage dates/timeline, and request number.
- Camera scanning needs `localhost` or HTTPS; staff scan page also allows pasting the token manually as a fallback.
- Request number format: `CERT-YYYY-000N` (e.g. `CERT-2026-0001`).
- Verification QR encodes `${BASE_URL}/verify/<qr_token>`.
- Seed data for demos: 3 departments, admin, clerk, principal, 2 HODs, 2 students. Document demo credentials in README (demo only).
- Code style: CommonJS (`require`/`module.exports`), 2-space indentation, small focused modules.
- On this Windows machine PowerShell may block `npm.ps1`; `npm.cmd` works. In cmd.exe plain `npm start` works. Document this in the final README.

## Folder Structure

```text
SHA CertiTrack/
├─ AGENTS.md                 # this spec + plan + progress
├─ package.json
├─ package-lock.json
├─ .env.example              # PORT, SESSION_SECRET, BASE_URL, DB_PATH, REMINDER_* (optional)
├─ .gitignore
├─ README.md                 # setup + demo steps (written in final step)
├─ server.js                 # starts server + cron
├─ data/                     # SQLite DB file generated here (gitignored)
├─ public/
│  ├─ css/style.css
│  ├─ js/scanner.js          # html5-qrcode logic
│  └─ js/charts.js           # Chart.js logic
└─ src/
   ├─ app.js                 # Express app setup + routes + error handlers
   ├─ config/constants.js    # roles, types, statuses, labels, reminder settings
   ├─ db/
   │  ├─ connection.js       # node:sqlite DatabaseSync + initializeDatabase()
   │  ├─ schema.sql          # all table + index definitions
   │  └─ seed.js             # demo departments/accounts
   ├─ middleware/
   │  ├─ auth.js             # requireLogin, requireRole, redirectByRole
   │  └─ viewLocals.js       # res.locals: current user, unread count, helpers
   ├─ services/
   │  ├─ requestService.js   # create request + state machine + history (transactions)
   │  ├─ qrService.js        # QR data URL generation
   │  ├─ notificationService.js
   │  └─ reminderService.js  # find stalled requests + notify
   ├─ controllers/
   │  ├─ authController.js
   │  ├─ publicController.js
   │  ├─ studentController.js
   │  ├─ staffController.js  # shared by clerk/hod/principal
   │  ├─ adminController.js
   │  └─ notificationController.js
   ├─ routes/
   │  ├─ authRoutes.js
   │  ├─ publicRoutes.js
   │  ├─ studentRoutes.js
   │  ├─ staffRoutes.js      # /staff for clerk, hod, principal
   │  ├─ adminRoutes.js
   │  └─ notificationRoutes.js
   ├─ jobs/reminderJob.js    # node-cron schedule + runnable --once
   └─ views/
      ├─ partials/           # header, footer, nav, alerts, status badge
      ├─ auth/               # login.ejs, register.ejs
      ├─ public/             # verify.ejs, scan.ejs, not-found.ejs
      ├─ student/            # dashboard.ejs, new-request.ejs, request-detail.ejs
      ├─ staff/              # dashboard.ejs, queue.ejs, review.ejs, scan.ejs
      ├─ admin/              # dashboard.ejs, users.ejs, user-form.ejs, departments.ejs, requests.ejs
      ├─ notifications.ejs
      ├─ home.ejs
      └─ errors/             # 403.ejs, 404.ejs, 500.ejs
```

Vendor assets: Bootstrap (now) and later Chart.js / html5-qrcode are served locally by mapping `node_modules/<pkg>/dist` or the package's browser build to `/vendor/...` in `src/app.js`. No CDN.

## Database Schema (SQLite, 5 tables)

All timestamps stored as ISO 8601 UTC strings (SQLite `TEXT`).

### `departments`
- `id` INTEGER PK AUTOINCREMENT
- `code` TEXT NOT NULL UNIQUE (e.g. `CSE`)
- `name` TEXT NOT NULL
- `created_at` TEXT NOT NULL

### `users`
- `id` INTEGER PK AUTOINCREMENT
- `name` TEXT NOT NULL
- `email` TEXT NOT NULL UNIQUE (case-insensitive)
- `password_hash` TEXT NOT NULL
- `role` TEXT NOT NULL CHECK in `student`, `clerk`, `hod`, `principal`, `admin`
- `department_id` INTEGER NULL REFERENCES `departments(id)`
- `roll_no` TEXT NULL UNIQUE
- `is_active` INTEGER NOT NULL DEFAULT 1 (0/1)
- `created_at` TEXT NOT NULL
- CHECK: `student` and `hod` must have `department_id`; `student` must have `roll_no`.

### `certificate_requests`
- `id` INTEGER PK AUTOINCREMENT
- `request_no` TEXT NOT NULL UNIQUE
- `student_id` INTEGER NOT NULL REFERENCES `users(id)`
- `department_id` INTEGER NOT NULL REFERENCES `departments(id)` (snapshot at submit time)
- `certificate_type` TEXT NOT NULL CHECK in `BONAFIDE`, `TRANSFER_CERTIFICATE`, `COURSE_COMPLETION`
- `purpose` TEXT NOT NULL
- `status` TEXT NOT NULL DEFAULT `SUBMITTED` CHECK in the 6 statuses
- `qr_token` TEXT NOT NULL UNIQUE
- `rejection_reason` TEXT NULL
- `rejected_by` INTEGER NULL REFERENCES `users(id)`
- `rejected_at` TEXT NULL
- `last_action_at` TEXT NOT NULL (updated on every stage move; reminder calculation uses this)
- `last_reminded_at` TEXT NULL (reminder dedupe for the current stalled stage)
- `collected_at` TEXT NULL
- `collected_by` INTEGER NULL REFERENCES `users(id)`
- `created_at` TEXT NOT NULL
- `updated_at` TEXT NOT NULL

### `request_history`
- `id` INTEGER PK AUTOINCREMENT
- `request_id` INTEGER NOT NULL REFERENCES `certificate_requests(id)` ON DELETE CASCADE
- `action` TEXT NOT NULL CHECK in `SUBMIT`, `APPROVE`, `REJECT`, `COLLECT`
- `from_status` TEXT NULL (NULL for `SUBMIT`) CHECK in statuses or NULL
- `to_status` TEXT NOT NULL CHECK in statuses
- `actor_id` INTEGER NOT NULL REFERENCES `users(id)`
- `actor_role` TEXT NOT NULL CHECK in roles (snapshot)
- `note` TEXT NULL (rejection reason or optional remark)
- `created_at` TEXT NOT NULL

### `notifications`
- `id` INTEGER PK AUTOINCREMENT
- `user_id` INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE
- `request_id` INTEGER NULL REFERENCES `certificate_requests(id)` ON DELETE CASCADE
- `type` TEXT NOT NULL CHECK in `STATUS_UPDATE`, `REMINDER`
- `title` TEXT NOT NULL
- `message` TEXT NOT NULL
- `is_read` INTEGER NOT NULL DEFAULT 0 (0/1)
- `created_at` TEXT NOT NULL

### Indexes
- `certificate_requests(status)`
- `certificate_requests(department_id, status)`
- `certificate_requests(student_id)`
- `request_history(request_id)`
- `notifications(user_id, is_read)`

### Reminder query logic
Stalled when `status IN ('SUBMITTED','CLERK_APPROVED','HOD_APPROVED')` AND `now - last_action_at >= 72 hours` AND (`last_reminded_at IS NULL OR last_reminded_at < last_action_at`). Create `REMINDER` notifications for responsible staff + all active admins, then set `last_reminded_at = now`.

## Pages

### Public
- `/` home/landing (done in Step 1)
- `/login`, `/register` (student self-registration only)
- `/verify/:token` public QR verification page (valid/invalid, status, timeline, student name, roll no, dept, type, request no)
- `/scan` public camera scan page that redirects to `/verify/:token`

### Student (`/student/...`)
- Dashboard: my requests, status badges, unread count, "New request" button
- New request form: certificate type + purpose
- Request detail: live timeline/history, rejection reason if any, QR code image, printable QR pass

### Staff (`/staff/...`, shared by clerk, hod, principal)
- Dashboard: pending queue, stats, stale (>3 days) highlight
- Queue: only the requests this role can act on (HOD filtered to own department)
- Review page: details, full history, Approve/Reject (reason); buttons/actions depend on role + current status
- Scan page: html5-qrcode scanner; clerk scans a `PRINCIPAL_APPROVED` QR and marks `COLLECTED`; manual token paste fallback

### Admin (`/admin/...`)
- Dashboard: Chart.js charts (status-wise, department-wise, type-wise)
- Users: list, create staff (clerk/hod/principal/admin), assign department to HOD, activate/deactivate, reset password
- Departments: add/edit
- All requests: read-only list + detail/history
- Reminder card/button: "Run reminder check now" (same service as cron, for demos)

### Shared
- Notifications page + navbar bell count, mark as read
- 403 / 404 / 500 error pages

## Build Order

### Step 1 - Base app scaffold (DONE)
Folder structure, `package.json`, all packages installed, Express server on port 3000, SQLite connection + all 5 tables/indexes created on startup, common Bootstrap 5 header/footer layout (mobile friendly, local Bootstrap), polished home page, `.gitignore`, `.env.example`, initial git repo + commit.

### Step 2 - Seed data + shared helpers
- `src/db/seed.js`: 3 departments, admin, clerk, principal, 2 HODs, 2 students (bcrypt hashed demo passwords). Idempotent / safe to re-run.
- npm script `seed`; verify data; add basic helper for ISO timestamps if useful.

### Step 3 - Auth + layout polish
- Session setup with `express-session`, flash messages (small custom session-based helper, no extra package), `requireLogin`, `requireRole`, role redirects.
- Student registration (validate roll no/dept/email/password), login, logout, change-password optional if time.
- Role-aware navbar, 403/404/500 pages, view locals (current user, unread count, date formatting, status labels).

### Step 4 - Student module
- `requestService.createRequest` (transaction: request row + `SUBMIT` history, request number, random token).
- New request form, student dashboard, request detail with timeline/history and QR image + printable QR pass.

### Step 5 - Public verify + scan
- `/verify/:token` page and invalid-token page.
- `/scan` public camera scan page (html5-qrcode) with manual token input fallback.

### Step 6 - Staff workflow
- State machine in `requestService` for approve/reject with role + department enforcement, transactions, history, status-update notifications to student.
- Shared staff dashboard/queue/review; clerk, HOD (dept-only), principal queues; reject reason validation.

### Step 7 - QR collection
- Staff scan page (`/staff/scan`): scan QR -> lookup request -> clerk confirms `COLLECTED`; history + notification; manual token fallback.

### Step 8 - Admin module
- Departments management, users management (create staff, activate/deactivate, reset password), all-requests list + read-only detail.
- Admin dashboard with Chart.js (status-wise, department-wise, type-wise).

### Step 9 - Reminders
- `notificationService` + `reminderService` + `node-cron` daily job in `reminderJob.js`.
- Navbar bell/unread count, notifications page + mark read.
- Admin "Run reminder check now" + CLI `npm run remind:once` for testing; test with backdated `last_action_at`.

### Step 10 - Final polish + docs + full test
- Charts on principal dashboard if useful, responsive UI pass.
- Full role-by-role demo walkthrough, HOD isolation test, state machine negative tests, reminder test.
- README with setup, demo accounts, test checklist, screenshots optional.
- Final commit.

## Progress

- [x] Step 1 - Base app scaffold
- [x] Step 2 - Seed data + shared helpers
- [x] Step 3 - Auth + layout polish
- [x] Step 4 - Student module
- [x] Step 5 - Public verify + scan
- [x] Step 6 - Staff workflow
- [x] Step 7 - QR collection
- [x] Step 8 - Admin module
- [x] Step 9 - Reminders
- [x] Step 10 - Final polish + docs + full test

## Final Implementation Notes (built in full)

All remaining steps were built in one go on user request. Final behaviour where it differs from the original plan above:

- **Public QR URL**: `${PUBLIC_URL}/scan/${qr_token}` (not `/verify/<token>`). Public routes are `/scan` (camera + manual token) and `/scan/:token`. Invalid tokens return 404 with a friendly page. `PUBLIC_URL` comes from `.env` (default `http://localhost:3000`).
- **Reminder job**: `node-cron` schedule from `REMINDER_CRON` (default `0 * * * *`, hourly) plus one run at server start. Threshold uses `STUCK_DAYS` from `.env` (default 3). Stuck stages are `SUBMITTED`, `CLERK_APPROVED`, `HOD_APPROVED`, and `PRINCIPAL_APPROVED` (Ready -> clerks + admins). Dedupe is **once per 24 hours per request** (`last_reminded_at`), reset on every stage move. Recipients: responsible desk's active staff (Clerk / HOD of the request department / Principal / Clerk for Ready) + all active admins; if a department has no HOD, admins still get it.
- **Ready notification**: exact English student message `Your certificate is ready. Please come and collect it.` (title "Certificate is Ready").
- **History actions**: `SUBMIT`, `APPROVE`, `REJECT`, `COLLECT`, and `SCAN` (staff desk receipt; does not change status). `request_history.action` CHECK includes `SCAN`.
- **Student timeline**: courier-style steps `Clerk, HOD, Principal, Ready, Collected`; live page polls `/student/requests/:id/status` every 5 seconds; all times displayed in IST; terminal requests stop polling.
- **A4 slip**: printable slip at `/student/requests/:id/slip` with QR image, student details and request number; print CSS hides nav/footer/buttons.
- **Admin tools added**: `POST /admin/reminders/run`, `POST /admin/demo/backdate` (makes a request look `STUCK_DAYS + 1` days old), Chart.js bar chart of average waiting time (hours) at Clerk/HOD/Principal desks, search + status/type/department filters, CSV export (`/admin/requests.csv`) with formula-injection protection, staff management + password reset + enable/disable. Admin remains read-only for approvals.
- **Security**: CSRF token in session, required as `_csrf` for all forms or `X-CSRF-Token` for scanner fetch; login session regeneration; `trust proxy = 1` and `COOKIE_SECURE=auto` so `Secure` cookie is set over the Cloudflare HTTPS tunnel while localhost HTTP still works; CSP `script-src 'self'` with all JS in `public/js`; parameterized queries; HOD department isolation and student ownership checks return 403/404 at the service layer.
- **Password rotation**: `npm run rotate-demo-passwords` updates seeded accounts and writes `.demo-credentials.txt` (gitignored), used before exposing via tunnel.
- **Tests**: `npm test` runs `tests/stage-rules.test.js`, `tests/reminders.test.js`, `tests/http-security.test.js` (48 tests) against temporary SQLite databases; all pass. README documents setup, demo accounts, walkthrough, reminders, tunnel and start-demo checklist.
- Seed contains 2 departments (CSE, ECE) and 8 accounts (admin, clerk, principal, 2 HODs, 3 students).
