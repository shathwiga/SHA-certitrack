# SHA CertiTrack

**QR-based college certificate tracking system** — a student submits a certificate request, the file moves through **Mentor → HOD → AD (Associate Dean) → Dean → Ready**, and the student collects it by showing a QR pass at the counter, where their **Mentor** scans it. Anyone can scan the QR (no login) to see the live status.

Mini project built with **Node.js + Express + EJS + SQLite + Bootstrap 5**. No React, no TypeScript, no paid services, no CDN — every CSS/JS library is served locally from `node_modules`.

---

## 1. Features

- **Student**: self-register, login, apply for a certificate (type + reason), printable **A4 slip with QR**, courier-style **live timeline** (Mentor / HOD / AD / Dean / Ready / Collected) that refreshes every 5 seconds without reloading the page, in-app notification with the Ready message **`Your certificate is ready. Please come and collect it.`**.
- **Mentor**: sees `SUBMITTED` files (and `Ready` files waiting for collection), camera scan page (`html5-qrcode`) + manual entry, Approve / Reject with reason, marks `Ready` files as **Collected** after scanning the student's QR pass.
- **HOD**: approves / rejects `MENTOR_APPROVED` files **of their own department only** (queues, dashboards, review pages and scan lookups are all filtered).
- **Associate Dean (AD)**: approves / rejects `HOD_APPROVED` files and sends them to the Dean.
- **Dean**: approves / rejects `AD_APPROVED` files. Approving makes the request **Ready** and notifies the student.
- **Admin**: never approves or rejects. Manages staff accounts (create / edit / enable-disable / reset password), dashboard counts, Chart.js bar chart of **average waiting time at each desk** (Mentor / HOD / AD / Dean), **stuck-files list** showing who holds each file, search + filters, **CSV export**, **Run reminder check now**, and a **demo backdate** option (makes a request look 4 days old).
- **Public**: `/scan` camera scanner page (with manual token box) and `/scan/:token` verification page showing student name, roll number, department, certificate type, live status and stage timeline. Invalid tokens show a friendly "Invalid or unknown QR code" page.
- **Stuck-file reminders**: run **once at server start** and then **every hour** (`node-cron`). Files in `SUBMITTED`, `MENTOR_APPROVED`, `HOD_APPROVED`, `AD_APPROVED` or `DEAN_APPROVED` (Ready) that have not moved for `STUCK_DAYS` days (default 3) trigger in-app `REMINDER` notifications to the responsible staff and all active admins — **at most once per 24 hours per request**.
- **Security**: bcrypt password hashing, signed-cookie session via `express-session` + login session regeneration, CSRF protection on **every** form (hidden `_csrf` field or `X-CSRF-Token` header for fetch), strict role checks in the service layer (never only hidden buttons), SQL parameters everywhere, CSP without inline scripts, account lockout after disable, and uniform 404 for other students' requests.

---

## 2. Roles and workflow

```
SUBMITTED → MENTOR_APPROVED → HOD_APPROVED → AD_APPROVED → DEAN_APPROVED ("Ready") → COLLECTED
```

| Current status | Responsible role | Action | Next status |
| --- | --- | --- | --- |
| `SUBMITTED` | `mentor` | Approve / Reject | `MENTOR_APPROVED` / `REJECTED` |
| `MENTOR_APPROVED` | `hod` (own department only) | Approve / Reject | `HOD_APPROVED` / `REJECTED` |
| `HOD_APPROVED` | `ad` (Associate Dean) | Approve / Reject | `AD_APPROVED` / `REJECTED` |
| `AD_APPROVED` | `dean` | Approve / Reject | `DEAN_APPROVED` ("Ready") / `REJECTED` |
| `DEAN_APPROVED` | `mentor` | Mark as Collected (after QR scan) | `COLLECTED` |

- `COLLECTED` and `REJECTED` are **final**. A rejected request cannot be revived — the student submits a fresh request.
- Rejection reason is **mandatory** (non-empty text, max 1000 characters).
- Every stage action (`SUBMIT`, `APPROVE`, `REJECT`, `COLLECT`) and every desk scan receipt (`SCAN`) is written to `request_history` with actor, role snapshot, note and UTC timestamp.
- Stage update + history insert + student notification happen in **one SQLite transaction**.
- **Admin can never approve, reject or collect** — the service throws `403`, and the admin pages show read-only views only.
- Scanning a QR as staff **does not change the status**; it records "File received at X desk" in the history and opens the review page.
- **Certificate types (9)**: Bonafide, Transfer Certificate (TC), Course Completion, 10th (SSLC), 11th, 12th (HSC), Diploma, Attendance and Internship Certificate.
- **QR token**: `crypto.randomBytes(32).toString('base64url')` (43 random URL-safe characters), completely separate from the request ID/number. The QR encodes `${PUBLIC_URL}/scan/<token>`.
- **Request number**: `CERT-YYYY-0001` (IST year).

---

## 3. Setup (Windows)

> **PowerShell note:** on this machine `npm` (npm.ps1) can be blocked by the execution policy. Use **`npm.cmd`** in PowerShell, or run plain `npm` in **cmd.exe**.

```powershell
# 1. Go to the project folder
cd "C:\Users\shathwiga\OneDrive\Documents\Default Project"

# 2. Install packages (already installed in node_modules if you received the folder)
npm.cmd install

# 3. Create your local .env from the example
Copy-Item .env.example .env
#    Edit .env and set a long random SESSION_SECRET.

# 4. Create tables + seed demo data (safe to run again)
npm.cmd run seed

# 5. Start the server
npm.cmd start
```

Open **http://localhost:3000**.

### `.env` settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Local port |
| `PUBLIC_URL` | `http://localhost:3000` | Base address placed inside every QR code (`PUBLIC_URL + /scan/<token>`). Set this to your tunnel URL when exposing through Cloudflare. |
| `SESSION_SECRET` | (required) | Long random string used to sign session cookies. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `COOKIE_SECURE` | `auto` | `auto` = session cookie gets `Secure` only when the request arrived over HTTPS. Works for both `http://localhost:3000` and an `https://*.trycloudflare.com` tunnel. Use `true` to force Secure, `false` to disable. |
| `STUCK_DAYS` | `3` | Days without movement before a file counts as stuck |
| `REMINDER_CRON` | `0 * * * *` | Cron schedule for the reminder job (default: hourly at minute 0; also runs once at server start) |
| `DB_PATH` | `./data/certitrack.db` | Optional local SQLite file location. If you set `DB_PATH`, the app always uses that local file (tests also set it). |
| `TURSO_DATABASE_URL` | (optional) | Turso Cloud database URL, e.g. `libsql://your-db-name.turso.io`. When set (and `DB_PATH` is not set), all data is stored in Turso and survives restarts/cold starts. |
| `TURSO_AUTH_TOKEN` | (optional) | Turso database auth token. Keep it secret; never commit it to GitHub. |

> The server reads `.env` **only at startup**. After changing `.env`, stop the terminal (`Ctrl+C`) and start again.

### Demo accounts created by `npm run seed`

These are **local demo passwords only**. They are stored as bcrypt hashes in `data/certitrack.db`.

| Role | Email | Default password (after seed) |
| --- | --- | --- |
| admin | `admin@certitrack.test` | `Admin@12345` |
| mentor | `mentor@certitrack.test` | `Mentor@12345` |
| ad (Associate Dean) | `ad@certitrack.test` | `Ad@12345` |
| dean | `dean@certitrack.test` | `Dean@12345` |
| hod (CSE) | `hod.cse@certitrack.test` | `HodCse@12345` |
| hod (ECE) | `hod.ece@certitrack.test` | `HodEce@12345` |
| hod (AIDS) | `hod.aids@certitrack.test` | `HodAids@12345` |
| hod (CYBER) | `hod.cyber@certitrack.test` | `HodCyber@12345` |
| hod (EEE) | `hod.eee@certitrack.test` | `HodEee@12345` |
| hod (MECH) | `hod.mech@certitrack.test` | `HodMech@12345` |
| hod (CYBER_CSE) | `hod.cybercse@certitrack.test` | `HodCyberCse@12345` |
| hod (ROBOT) | `hod.robot@certitrack.test` | `HodRobot@12345` |
| student (CSE) | `student1@certitrack.test` | `Student@12345` |
| student (CSE) | `student2@certitrack.test` | `Student@12345` |
| student (ECE) | `student3@certitrack.test` | `Student@12345` |

Demo students: **Arun Kumar** (`CSE23001`), **Divya Nandhini** (`CSE23002`), **Karthik Raja** (`ECE23001`).
Departments: **CSE**, **ECE**, **AIDS** (Artificial Intelligence and Data Science), **CYBER** (Cyber Security), **EEE** (Electrical and Electronics Engineering), **MECH** (Mechanical Engineering), **CYBER_CSE** (Cyber Security with CSE), **ROBOT** (Robot Engineering).

### Rotate demo passwords before exposing the app

```powershell
npm.cmd run rotate-demo-passwords
```

- Generates a new random 16-character password for each seeded account, updates the DB hashes, prints the new passwords once, and saves them to **`.demo-credentials.txt`** (gitignored).
- Run this **before** starting a public tunnel, and never commit `.env` or `.demo-credentials.txt`.
- The rotate script does **not** reset `admin@certitrack.test`'s email; only passwords change.
- Note: `npm run seed` is idempotent and will **not** reset existing passwords. To go back to the default demo passwords, delete `data/certitrack.db*` and run `npm.cmd run seed` again.

### Reset the database (fresh demo)

Stop the server, delete the database files, and seed again:

```powershell
Remove-Item data\certitrack.db* -Force
npm.cmd run seed
npm.cmd start
```

> **Old workflow database?** The role and status CHECK constraints changed (Clerk/Principal → Mentor/AD/Dean). Delete old `data/certitrack.db*` and reseed before running this version.

---

## 4. Run tests

```powershell
npm.cmd test
```

The automated suite uses **temporary SQLite databases** (never your real `data/certitrack.db`) and runs **51 tests**:

- `tests/stage-rules.test.js` — request creation/token, student isolation, stage rules, skipped stages, double approval, HOD department isolation, mandatory rejection reasons, terminal states, Mentor collection rules, admin cannot approve, queues, scan receipts, public token lookup, admin counts/averages, stuck list, CSV escaping, IST formatting.
- `tests/reminders.test.js` — reminder recipients per stage (Mentor / HOD / AD / Dean / Mentor for Ready), stage moves reset cooldown, 24-hour dedupe, terminal states never reminded, admins still reminded when a department has no HOD.
- `tests/http-security.test.js` — real Express app on a random port: guest redirects, CSRF rejection on forms and scanner fetch, login for every role, cross-role 403 matrix, student registration validation and bcrypt hashing, student data isolation (404), public verify valid/invalid, full workflow through Mentor → HOD (CSE only) → AD → Dean → Ready, exact English Ready notification (`Your certificate is ready. Please come and collect it.`), Mentor QR collection, admin dashboard/chart data/filters/CSV/read-only view, staff management with disable + re-enable, self-disable guard, admin backdate + reminder run, notification privacy, logout cookie clearing, 413 oversized body, malformed IDs.

Useful helper for reminder demos in cmd/CI:

```powershell
npm.cmd run remind:once
```

---

## 5. Demo walkthrough (role by role)

Tip: use a phone/another browser profile or incognito window for the public pages.

### A. Student flow

1. Open `/register` and create a student account (or login as `student1`).
2. **New Request** → choose certificate type and type a reason → submit.
3. You land on the **printable A4 slip**. It contains your details, request number, and a QR code whose link starts with `PUBLIC_URL`.
   Click **Print A4 Slip** (or `Ctrl+P`) — the navbar, buttons and footer are hidden on print; only the slip prints.
4. Open **My Requests → View live status**. The courier timeline has 6 steps: Mentor, HOD, AD, Dean, Ready, Collected. It refreshes every 5 seconds automatically (no page reload) and times are in **IST**.
5. When the Dean approves, the page shows **"Your certificate is Ready!"** with **"Your certificate is ready. Please come and collect it."**, and the bell icon shows an unread notification.

### B. Mentor flow

1. Login as `mentor`. Dashboard lists `SUBMITTED` files and `Ready` (`DEAN_APPROVED`) files waiting for collection.
2. On a `SUBMITTED` file open **Review** → **Approve** (moves to `MENTOR_APPROVED`) or **Reject** with a mandatory reason.
3. **Scan page** (`/mentor/scan`): allow camera permission, or use **Manual Entry** fallback (full QR link, token, `CERT-2026-0001`, or numeric request ID).
4. Scanning opens the request review page and records **"File received at Mentor desk"** in history. It never changes the status by itself.
5. When the request is `Ready` (`DEAN_APPROVED`), scan the student's QR pass (or enter the ID) and click **Mark as Collected**. Status becomes `COLLECTED` (final).

### C. HOD flow (department isolation)

1. Login as `hod.cse` → dashboard shows only CSE requests waiting at `MENTOR_APPROVED`.
2. Open a CSE request after the Mentor approves → Approve or Reject with reason.
3. Try logging in as `hod.ece` and opening the CSE request URL directly → **403**. ECE requests are invisible to the CSE HOD queue and cannot be acted on or scanned.

### D. AD (Associate Dean) flow

1. Login as `ad` → dashboard lists `HOD_APPROVED` files.
2. Approve → `AD_APPROVED` (forwarded to the Dean), or Reject with reason.

### E. Dean flow

1. Login as `dean` → dashboard lists `AD_APPROVED` files.
2. Approve → `Ready` (student is notified with **"Your certificate is ready. Please come and collect it."**), or Reject with reason.

### F. Admin flow

1. Login as `admin` → dashboard shows **Total / Pending / Ready / Rejected** counts, the **Chart.js bar chart** of average hours spent at Mentor, HOD, AD and Dean desks, the **Stuck Files** card, search + status/type/department filters, and **Export CSV (same filters)**.
2. **Manage Staff / + Add Staff**: create mentor/HOD/AD/dean/admin, assign a department to Mentor and HOD, edit, reset password, disable/re-enable. Disabled accounts are logged out on their next request and cannot login. Self-disable and changing your own admin role are blocked, and the last active admin is protected.
3. Admin request view is **read-only** (no Approve/Reject/Collect buttons or routes).

### G. Public verification and scanning

1. Open `/scan` (camera) or directly `/scan/<token>`.
2. Valid token → status card with student name, roll number, department, certificate type, status badge and the stage timeline. No login required. Email and purpose are **not** shown.
3. Invalid/guessable token (e.g. request number, short string, wrong token) → **404 "Invalid or unknown QR code"** page.

### H. Stuck-file reminder demo

1. As a student, submit a fresh request (status `SUBMITTED`).
2. Login as **admin** → in **Stuck-file Reminders**, choose the request under "Demo option: make a request look 4 days old" → **Backdate selected request**. (This sets `last_action_at` to `STUCK_DAYS + 1` days ago.)
3. The request appears in **Stuck Files** with holder **Mentor**.
4. Click **Run reminder check now** → `REMINDER` notifications are created for all active **mentor** accounts and all active **admins** (not for the student, HOD, AD or Dean at this stage).
5. Click **Run reminder check now** again immediately → 0 new reminders sent (dedupe within 24 hours).
6. Login as mentor and open the bell/notifications page to see **"Stuck file reminder: CERT-..."**.
7. Rotate the demo through the stages:
   - `SUBMITTED` → active **mentors** + active admins.
   - `MENTOR_APPROVED` → active **HODs of the request's department** + active admins.
   - `HOD_APPROVED` → active **ADs** + active admins.
   - `AD_APPROVED` → active **Deans** + active admins.
   - `DEAN_APPROVED` (Ready) → active **mentors** + active admins.
   If a department has no HOD, admins still get the reminder.

---

## 6. Host on Vercel with permanent data (Turso Cloud)

This project includes `api/index.js`, `vercel.json` and a small Turso connection bridge (`src/db/tursoSync.js` + `src/db/tursoWorker.js`), so it can run on Vercel as a Node.js Function with **permanent** cloud storage.

**Why Turso?** Vercel's filesystem is read-only except `/tmp`, so a plain SQLite file there is temporary: new staff/student accounts vanish when Vercel recycles the function (causing random "not found" / 403 / 404 errors). Turso is a free hosted SQLite database (no credit card needed). When `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` are set, every request, user and notification is saved in Turso and stays there.

### Create the Turso database (one time)

1. Open [turso.tech](https://turso.tech) → **Try Cloud free** → **Continue with GitHub** → Authorize.
2. Click **Create Database**.
   - Name: `sha-certitrack` (small letters and hyphens only; no spaces)
   - Location: `aws-ap-south-1` (Mumbai, nearest region)
   - Leave the experimental toggle off, then **Create Database**.
3. Copy the **Database URL** (like `libsql://sha-certitrack-<name>.aws-ap-south-1.turso.io`).
4. Open **Tokens** → **Create Token**:
   - Expires: **Never**
   - Authorization Level: **Read & Write**
   - Click **Create Token** and copy it immediately (it is shown only once).

### Deploy / configure steps

1. Push the project to GitHub (see section 3 commands / repo setup).
2. Open [vercel.com](https://vercel.com) → **Add New → Project** → import your GitHub repo.
3. Framework Preset: **Other** (Vercel auto-detects the `api/` folder and `vercel.json`).
4. Go to Project → **Settings → Environment Variables** and add:
   - `SESSION_SECRET` = any long random string
   - `COOKIE_SECURE` = `auto`
   - `STUCK_DAYS` = `3`
   - `TURSO_DATABASE_URL` = your `libsql://...` URL
   - `TURSO_AUTH_TOKEN` = your token (keep secret!)
   - `PUBLIC_URL` = `https://your-project-name.vercel.app` (optional — if omitted, the app uses Vercel's deployment URL automatically)
5. Deploy, then open the `https://your-project-name.vercel.app` URL.
6. On the first request with an empty database, the app creates all tables and adds the 15 demo accounts (default passwords from section 3). After that, all new staff, students, requests and notifications stay saved.
7. Login with `admin@certitrack.test` / `Admin@12345` (or mentor/ad/dean/HOD/student demo accounts from the table in section 3).

If you add or change Environment Variables after deploying, click **Redeploy** once so the new values are picked up.

> Local use: if `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` are in `.env` (and `DB_PATH` is not set), `npm start` also uses Turso. Remove them or set `DB_PATH=./data/certitrack.db` to use the local SQLite file instead. `npm test` always uses temporary local SQLite files.

**Vercel notes:**
- The `node-cron` background job does not run on serverless. The admin **Run reminder check now** button still works.
- On Vercel with Turso, login with the **default demo passwords** (the Turso database starts fresh); local `.demo-credentials.txt` passwords belong to the local SQLite file only.
- Without Turso env vars, the app falls back to a temporary `/tmp/certitrack.db`: things work for a demo, but new data resets on cold start/redeploy.
- The default demo accounts are for college demonstration only — don't use them for a real college deployment.

---

## 7. Exposing the app with a Cloudflare quick tunnel

Quick tunnels are **temporary** and get a new random `https://<words>.trycloudflare.com` address every time you start them.

### Install cloudflared (Windows)

Option A (winget):

```powershell
winget install --id Cloudflare.cloudflared -e
```

Option B (portable exe, used on this machine):

```powershell
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\cloudflared" | Out-Null
curl.exe -L --fail -o "$env:LOCALAPPDATA\cloudflared\cloudflared.exe" `
  "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
& "$env:LOCALAPPDATA\cloudflared\cloudflared.exe" --version
```

Optional: add it to PATH with `setx PATH "$env:LOCALAPPDATA\cloudflared;$env:PATH"` (open a new terminal afterwards).

### Start the tunnel

Terminal 1 (app):

```powershell
npm.cmd start
```

Terminal 2 (tunnel):

```powershell
& "$env:LOCALAPPDATA\cloudflared\cloudflared.exe" tunnel --url http://localhost:3000 --no-autoupdate
```

Copy the printed `https://<something>.trycloudflare.com` address. Wait until the log line `Registered tunnel connection` appears (the DNS name can take a few seconds).

### Point the app at the tunnel

Edit `.env`:

```env
PUBLIC_URL=https://<something>.trycloudflare.com
COOKIE_SECURE=auto
SESSION_SECRET=<long random string>
```

Then **restart the app** (`Ctrl+C`, then `npm.cmd start`). Why these settings matter:

- **`PUBLIC_URL`** is encoded into every new QR code, so a phone scanning the slip opens the **HTTPS tunnel URL**, not `localhost` (which only works on the server machine). Existing QR slips keep the old URL — generate a new request or edit `PUBLIC_URL` before the demo.
- **`COOKIE_SECURE=auto`**: the app sets `app.set('trust proxy', 1)`, so Express sees `req.secure === true` behind Cloudflare's `X-Forwarded-Proto: https`. The session cookie is sent with `HttpOnly; Secure; SameSite=Lax` over the tunnel, while `http://localhost:3000` still works without Secure.
- The tunnel request body limit, CSRF checks and `form-action 'self'` CSP all work because every form posts back to the same HTTPS origin.
- CORS is not needed — everything is same-origin.

### Before sharing the tunnel URL

1. Run `npm.cmd run rotate-demo-passwords` and note the new passwords (also saved in `.demo-credentials.txt`).
2. Make sure `.env` and `.demo-credentials.txt` are **not** committed (they are in `.gitignore`).
3. Check that `SESSION_SECRET` is a real random value (the server prints a warning if it is missing).
4. Open the tunnel URL in a browser → login works → submit a request → the slip QR starts with `https://<something>.trycloudflare.com/scan/...` → open that link on a phone with mobile data (no login) and see the live status.
5. Camera scanning needs `localhost` or HTTPS. On the tunnel, the browser asks for camera permission on the staff scan page. If the camera is blocked or unavailable, the **Manual Entry** box works everywhere.
6. Stop the tunnel with `Ctrl+C` when the demo ends — the URL stops working. Restarting the tunnel gives a new URL, so update `PUBLIC_URL` and restart the app again.

### Start-demo checklist

- [ ] `npm.cmd test` passes (51/51).
- [ ] Database seeded and clean (`npm.cmd run seed` if needed).
- [ ] `.env` has `PUBLIC_URL` = current tunnel URL, random `SESSION_SECRET`, `COOKIE_SECURE=auto`.
- [ ] Demo passwords rotated (`npm.cmd run rotate-demo-passwords`) before exposing.
- [ ] App started after editing `.env`; terminal shows the tunnel URL as "Public URL used in QR codes".
- [ ] Tunnel is running (`Registered tunnel connection`).
- [ ] Login as each role once to check the dashboards.
- [ ] Student request → slip QR uses the `https://...trycloudflare.com` link → print works.
- [ ] Mentor → HOD (own dept) → AD → Dean → Ready → student sees "Your certificate is ready. Please come and collect it." → Mentor marks Collected.
- [ ] Public verify works on a phone without login; invalid token shows the not-found page.
- [ ] Admin dashboard chart, filters, CSV, backdate + Run reminder check now, bell notification.

---

## 8. Project structure

```text
SHA CertiTrack/
├─ AGENTS.md                  # spec + build plan + progress
├─ README.md
├─ package.json
├─ vercel.json                # Vercel function rewrite + bundled view/static files
├─ api/
│  └─ index.js                # Vercel serverless entry (Turso when configured, else temp SQLite + cold-start seed)
├─ .env.example               # PORT, PUBLIC_URL, SESSION_SECRET, COOKIE_SECURE, STUCK_DAYS, REMINDER_CRON
├─ server.js                  # starts the server + reminder cron
├─ data/                      # SQLite DB (gitignored, created at startup)
├─ logs/                      # local logs (gitignored)
├─ public/
│  ├─ css/style.css           # all app styles + print/A4 styles
│  └─ js/
│     ├─ app.js               # confirm dialogs, staff form department toggle
│     ├─ tracking.js          # 5-second live polling of the timeline
│     ├─ scanner.js           # staff html5-qrcode scanner + POST to scan URL
│     ├─ public-scanner.js    # public /scan camera scanner
│     ├─ charts.js            # Chart.js bar chart
│     └─ print.js             # window.print() for the A4 slip
├─ tests/
│  ├─ seedTestData.js         # inserts test departments/accounts into a temp DB
│  ├─ stage-rules.test.js
│  ├─ reminders.test.js
│  └─ http-security.test.js
└─ src/
   ├─ app.js                  # Express setup, security headers/CSP, session, routes, error handler
   ├─ config/                 # loadEnv, config, constants
   ├─ db/                     # connection (local SQLite or Turso), tursoSync/tursoWorker bridge, schema.sql, seed.js, demoAccounts.js, rotateDemoPasswords.js
   ├─ middleware/             # auth, csrf, viewLocals
   ├─ services/               # requestService (state machine), userService, notificationService, qrService, reminderService
   ├─ controllers/            # auth, public, student, staff, admin, notification
   ├─ routes/                 # auth, public, student, staff (mounted at /mentor, /hod, /ad, /dean), admin, notification
   ├─ jobs/                   # reminderJob (node-cron), runReminderOnce CLI
   ├─ utils/                  # httpError, time (IST), flash, validation, csv
   └─ views/                  # EJS pages + partials
```

---

## 9. Notes and troubleshooting

- **PowerShell `npm.ps1` blocked**: use `npm.cmd start`, `npm.cmd test`, etc., or use cmd.exe.
- **Port already in use**: change `PORT` in `.env` and restart; update the tunnel command to the same port.
- **Camera not opening**: camera requires `http://localhost` or HTTPS. Over the tunnel, allow camera permission in the browser prompt. Use manual entry as fallback.
- **Session storage**: `express-session` uses a custom signed-cookie store (`src/middleware/sessionStore.js`) with only user id + flash message, so logins survive local restarts and Vercel cold starts. CSRF tokens live in a separate signed cookie. With `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` set, all users/requests/notifications are permanent in Turso Cloud. Without Turso env vars, Vercel falls back to temporary `/tmp/certitrack.db` and new staff/students can reset on cold start. Locally, data stays in `data/certitrack.db` (or Turso if configured in `.env`).
- **Turso bridge**: `src/db/tursoSync.js` runs `@libsql/client` inside a worker thread (`src/db/tursoWorker.js`) and waits synchronously, so the rest of the app keeps its simple `db.prepare(...).get/all/run` code. `DB_PATH` set explicitly always wins and uses local SQLite (tests rely on this).
- **Reminder check at startup**: `[reminder:startup] stuck=.. reminded=..` is printed when the server starts. `runReminderCheck` uses `last_action_at <= now - STUCK_DAYS days` and skips files reminded within the last 24 hours (`last_reminded_at > now - 24h`). Stage moves clear `last_reminded_at`, so a file that moves to a new desk can be reminded again after it becomes stuck at that new desk.
- **`node:sqlite` warning**: `ExperimentalWarning` is hidden by `--disable-warning=ExperimentalWarning` in the npm scripts.
- **Tests never touch real data**: each test file sets `DB_PATH` to its own temporary folder before loading the DB connection.
- **Security headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(self)`, and a Content-Security-Policy with `script-src 'self'` (no inline scripts). All page JS lives in `public/js`.
- **Changing schema**: if you change `src/db/schema.sql` CHECK constraints on an existing DB, delete `data/certitrack.db*` and reseed (SQLite keeps old table definitions otherwise).
