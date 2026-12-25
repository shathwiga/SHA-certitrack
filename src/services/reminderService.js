// Stuck-file reminders and the demo "make this request 4 days old" tool.

const { db } = require('../db/connection');
const {
  ROLES,
  STATUSES,
  NOTIFICATION_TYPES,
  CERTIFICATE_TYPE_LABELS,
  TERMINAL_STATUSES,
} = require('../config/constants');
const { STUCK_DAYS, DAY_MS } = require('../config/config');
const HttpError = require('../utils/httpError');
const { nowIso } = require('../utils/time');
const { createNotification } = require('./notificationService');
const requestService = require('./requestService');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function getResponsibleStaff(request) {
  if (request.status === STATUSES.SUBMITTED || request.status === STATUSES.DEAN_APPROVED) {
    return db
      .prepare("SELECT id, name FROM users WHERE role = 'mentor' AND is_active = 1 ORDER BY id")
      .all();
  }
  if (request.status === STATUSES.MENTOR_APPROVED) {
    return db
      .prepare(
        "SELECT id, name FROM users WHERE role = 'hod' AND is_active = 1 AND department_id = ? ORDER BY id"
      )
      .all(request.department_id);
  }
  if (request.status === STATUSES.HOD_APPROVED) {
    return db
      .prepare("SELECT id, name FROM users WHERE role = 'ad' AND is_active = 1 ORDER BY id")
      .all();
  }
  if (request.status === STATUSES.AD_APPROVED) {
    return db
      .prepare("SELECT id, name FROM users WHERE role = 'dean' AND is_active = 1 ORDER BY id")
      .all();
  }
  return [];
}

function getActiveAdmins() {
  return db.prepare("SELECT id, name FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY id").all();
}

// Checks all active requests that have not moved for STUCK_DAYS days.
// Sends in-app REMINDER notifications to responsible staff + all admins,
// at most once per day per request. Returns a small summary for logs/UI.
function runReminderCheck(options = {}) {
  const nowDate = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const now = nowIso(nowDate);
  const cooldownCutoff = nowIso(new Date(nowDate.getTime() - ONE_DAY_MS));

  db.exec('BEGIN IMMEDIATE');
  try {
    const stuck = requestService.getStuckRequests(nowDate);
    let remindedRequests = 0;
    let notificationsCreated = 0;
    let skippedRecent = 0;

    for (const request of stuck) {
      // At most one reminder batch per request in any 24 hour window.
      if (request.last_reminded_at && request.last_reminded_at > cooldownCutoff) {
        skippedRecent += 1;
        continue;
      }

      const recipients = new Map();
      for (const user of getResponsibleStaff(request)) recipients.set(user.id, user);
      for (const admin of getActiveAdmins()) recipients.set(admin.id, admin);

      const holder = requestService.getHolderLabel(request);
      const typeLabel = CERTIFICATE_TYPE_LABELS[request.certificate_type] || request.certificate_type;
      const title = `Stuck file reminder: ${request.request_no}`;
      const message = `${request.request_no} (${typeLabel}) has not moved for ${STUCK_DAYS}+ days. It is currently with: ${holder}. Please take action.`;

      for (const recipient of recipients.values()) {
        createNotification({
          userId: recipient.id,
          requestId: request.id,
          type: NOTIFICATION_TYPES.REMINDER,
          title,
          message,
          createdAt: now,
        });
        notificationsCreated += 1;
      }

      db.prepare('UPDATE certificate_requests SET last_reminded_at = ? WHERE id = ?').run(
        now,
        request.id
      );
      remindedRequests += 1;
    }

    db.exec('COMMIT');
    return {
      checkedAt: now,
      stuckCount: stuck.length,
      remindedRequests,
      notificationsCreated,
      skippedRecent,
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackErr) {
      // ignore rollback errors, rethrow original
    }
    throw err;
  }
}

// Demo helper for the viva: make an active request look STUCK_DAYS + 1 days old
// and reset its reminder cooldown so "Run reminder check now" shows notifications.
function makeRequestLookOld(requestId, options = {}) {
  const nowDate = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const days = Number(options.days) > 0 ? Number(options.days) : STUCK_DAYS + 1;

  const request = requestService.getRequestRow(requestId);
  if (!request) {
    throw new HttpError(404, 'Request not found.');
  }
  if (TERMINAL_STATUSES.includes(request.status)) {
    throw new HttpError(400, 'Only active requests can be made older for the demo.');
  }

  const newLastActionAt = nowIso(new Date(nowDate.getTime() - days * DAY_MS));
  db.prepare(
    'UPDATE certificate_requests SET last_action_at = ?, last_reminded_at = NULL WHERE id = ?'
  ).run(newLastActionAt, request.id);

  return requestService.getRequestRow(request.id);
}

module.exports = { runReminderCheck, makeRequestLookOld };
