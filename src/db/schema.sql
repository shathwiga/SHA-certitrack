-- SHA CertiTrack database schema (SQLite)
-- All timestamps are stored as ISO 8601 UTC strings, for example 2026-12-24T10:30:00.000Z.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- 1. Departments
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- 2. Users (students, staff and admin all live here)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'mentor', 'hod', 'ad', 'dean', 'admin')),
  department_id INTEGER REFERENCES departments(id),
  roll_no TEXT UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Students and HODs must belong to a department.
  CHECK (role NOT IN ('student', 'hod') OR department_id IS NOT NULL),
  -- Every student needs a roll number.
  CHECK (role <> 'student' OR roll_no IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- 3. Certificate requests
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_no TEXT NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES users(id),
  -- Snapshot of the student's department when the request was submitted.
  department_id INTEGER NOT NULL REFERENCES departments(id),
  certificate_type TEXT NOT NULL CHECK (
    certificate_type IN (
      'BONAFIDE',
      'TRANSFER_CERTIFICATE',
      'COURSE_COMPLETION',
      'TENTH_CERTIFICATE',
      'ELEVENTH_CERTIFICATE',
      'TWELFTH_CERTIFICATE',
      'DIPLOMA_CERTIFICATE',
      'CONDUCT_CERTIFICATE',
      'CHARACTER_CERTIFICATE',
      'MIGRATION_CERTIFICATE',
      'PROVISIONAL_CERTIFICATE',
      'CONSOLIDATED_MARKSHEET',
      'STUDY_CERTIFICATE',
      'ATTENDANCE_CERTIFICATE',
      'MEDIUM_OF_INSTRUCTION',
      'NO_OBJECTION_CERTIFICATE',
      'INTERNSHIP_CERTIFICATE',
      'DUPLICATE_CERTIFICATE'
    )
  ),
  purpose TEXT NOT NULL CHECK (length(trim(purpose)) > 0),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (
    status IN (
      'SUBMITTED',
      'MENTOR_APPROVED',
      'HOD_APPROVED',
      'AD_APPROVED',
      'DEAN_APPROVED',
      'COLLECTED',
      'REJECTED'
    )
  ),
  -- Random unguessable token used in the QR code (separate from the request id).
  qr_token TEXT NOT NULL UNIQUE,
  rejection_reason TEXT,
  rejected_by INTEGER REFERENCES users(id),
  rejected_at TEXT,
  -- Updated on every stage move. The reminder job checks this timestamp.
  last_action_at TEXT NOT NULL,
  -- Set when a stalled-stage reminder is sent; avoids duplicate reminders.
  last_reminded_at TEXT,
  collected_at TEXT,
  collected_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- A rejected request must always carry a reason.
  CHECK (
    status <> 'REJECTED'
    OR (rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)
  )
);

-- ---------------------------------------------------------------------------
-- 4. Request history (one row for every stage action)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS request_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES certificate_requests(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('SUBMIT', 'APPROVE', 'REJECT', 'COLLECT', 'SCAN')),
  from_status TEXT CHECK (
    from_status IS NULL
    OR from_status IN (
      'SUBMITTED',
      'MENTOR_APPROVED',
      'HOD_APPROVED',
      'AD_APPROVED',
      'DEAN_APPROVED',
      'COLLECTED',
      'REJECTED'
    )
  ),
  to_status TEXT NOT NULL CHECK (
    to_status IN (
      'SUBMITTED',
      'MENTOR_APPROVED',
      'HOD_APPROVED',
      'AD_APPROVED',
      'DEAN_APPROVED',
      'COLLECTED',
      'REJECTED'
    )
  ),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  -- Snapshot of the actor's role at the time of the action.
  actor_role TEXT NOT NULL CHECK (
    actor_role IN ('student', 'mentor', 'hod', 'ad', 'dean', 'admin')
  ),
  note TEXT,
  created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- 5. In-app notifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id INTEGER REFERENCES certificate_requests(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('STATUS_UPDATE', 'REMINDER')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Indexes for common lookups
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_requests_status
  ON certificate_requests(status);

CREATE INDEX IF NOT EXISTS idx_requests_department_status
  ON certificate_requests(department_id, status);

CREATE INDEX IF NOT EXISTS idx_requests_student
  ON certificate_requests(student_id);

CREATE INDEX IF NOT EXISTS idx_history_request
  ON request_history(request_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read
  ON notifications(user_id, is_read);
