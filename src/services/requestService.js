// Core certificate request rules live here:
// create request, stage transitions, permissions, history, timeline and admin queries.
// Every rule is enforced here (not only in the views).

const crypto = require('node:crypto');
const { db } = require('../db/connection');
const {
  ROLES,
  STAFF_ROLES,
  ROLE_LABELS,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABELS,
  STATUSES,
  STATUS_LABELS,
  STAGE_RULES,
  COLLECT_ROLE,
  REMINDER_STATUSES,
  TERMINAL_STATUSES,
  HISTORY_ACTIONS,
  NOTIFICATION_TYPES,
  READY_MESSAGE,
} = require('../config/constants');
const { STUCK_DAYS, DAY_MS } = require('../config/config');
const HttpError = require('../utils/httpError');
const { nowIso, formatIST, getISTYear, diffInDays } = require('../utils/time');
const { createNotification } = require('./notificationService');

const REQUEST_SELECT = `
  SELECT r.*,
         u.name AS student_name,
         u.roll_no AS student_roll_no,
         u.email AS student_email,
         d.code AS department_code,
         d.name AS department_name,
         rj.name AS rejected_by_name,
         col.name AS collected_by_name
  FROM certificate_requests r
  JOIN users u ON u.id = r.student_id
  JOIN departments d ON d.id = r.department_id
  LEFT JOIN users rj ON rj.id = r.rejected_by
  LEFT JOIN users col ON col.id = r.collected_by
`;

const MAX_PURPOSE_LENGTH = 1000;
const MAX_REASON_LENGTH = 1000;

function clean(value) {
  return String(value ?? '').trim();
}

function withTransaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackErr) {
      // ignore rollback errors, rethrow original error
    }
    throw err;
  }
}

function getRequestRow(id) {
  return db.prepare(`${REQUEST_SELECT} WHERE r.id = ?`).get(id) || null;
}

function listHistory(requestId) {
  return db
    .prepare(
      `SELECT h.*, u.name AS actor_name
       FROM request_history h
       JOIN users u ON u.id = h.actor_id
       WHERE h.request_id = ?
       ORDER BY h.created_at ASC, h.id ASC`
    )
    .all(requestId);
}

// ---------------------------------------------------------------------------
// Student side
// ---------------------------------------------------------------------------

function listRequestsForStudent(studentId) {
  return db
    .prepare(
      `${REQUEST_SELECT}
       WHERE r.student_id = ?
       ORDER BY r.created_at DESC, r.id DESC`
    )
    .all(studentId);
}

// Always scopes by student_id, so a student can never load another student's request.
function getRequestForStudent(requestId, studentId) {
  const row = db
    .prepare(`${REQUEST_SELECT} WHERE r.id = ? AND r.student_id = ?`)
    .get(requestId, studentId);
  if (!row) {
    throw new HttpError(404, 'Request not found.');
  }
  return row;
}

function createRequest(student, input = {}) {
  if (!student || student.role !== ROLES.STUDENT) {
    throw new HttpError(403, 'Only students can apply for a certificate.');
  }

  const certificateType = clean(input.certificateType);
  if (!Object.values(CERTIFICATE_TYPES).includes(certificateType)) {
    throw new HttpError(400, 'Please select a valid certificate type.');
  }

  const purpose = clean(input.purpose);
  if (!purpose) {
    throw new HttpError(400, 'Please enter the reason for your request.');
  }
  if (purpose.length > MAX_PURPOSE_LENGTH) {
    throw new HttpError(400, `Reason must be ${MAX_PURPOSE_LENGTH} characters or less.`);
  }
  if (!student.department_id) {
    throw new HttpError(400, 'Your account is missing a department. Please contact the admin.');
  }

  const nowDate = new Date();
  const now = nowIso(nowDate);
  const year = getISTYear(nowDate);
  const prefix = `CERT-${year}-`;

  return withTransaction(() => {
    // Next sequence number for this year, e.g. CERT-2026-0001.
    const seqRow = db
      .prepare(
        `SELECT COALESCE(MAX(CAST(substr(request_no, ?) AS INTEGER)), 0) + 1 AS next_seq
         FROM certificate_requests
         WHERE request_no LIKE ?`
      )
      .get(prefix.length + 1, `${prefix}%`);
    const requestNo = `${prefix}${String(Number(seqRow.next_seq)).padStart(4, '0')}`;
    const qrToken = crypto.randomBytes(32).toString('base64url');

    const info = db
      .prepare(
        `INSERT INTO certificate_requests
           (request_no, student_id, department_id, certificate_type, purpose, status,
            qr_token, last_action_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        requestNo,
        student.id,
        student.department_id,
        certificateType,
        purpose,
        STATUSES.SUBMITTED,
        qrToken,
        now,
        now,
        now
      );

    const requestId = Number(info.lastInsertRowid);

    db.prepare(
      `INSERT INTO request_history
         (request_id, action, from_status, to_status, actor_id, actor_role, note, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, NULL, ?)`
    ).run(requestId, HISTORY_ACTIONS.SUBMIT, STATUSES.SUBMITTED, student.id, student.role, now);

    return getRequestRow(requestId);
  });
}

// ---------------------------------------------------------------------------
// Timeline (courier style) + auto-refresh JSON
// ---------------------------------------------------------------------------

function buildTimeline(request, history = listHistory(request.id)) {
  const decisions = history.filter(
    (item) => item.action === HISTORY_ACTIONS.APPROVE || item.action === HISTORY_ACTIONS.REJECT
  );

  function findDecision(fromStatus) {
    return decisions.find((item) => item.from_status === fromStatus) || null;
  }

  const decisionNodes = [
    {
      key: 'mentor',
      label: 'Mentor',
      fromStatus: STATUSES.SUBMITTED,
      pendingDetail: 'Waiting for Mentor approval',
      approvedDetail: (event) => `Approved by Mentor ${event.actor_name}`,
    },
    {
      key: 'hod',
      label: 'HOD',
      fromStatus: STATUSES.MENTOR_APPROVED,
      pendingDetail: 'Waiting for HOD approval',
      approvedDetail: (event) => `Approved by HOD ${event.actor_name}`,
    },
    {
      key: 'ad',
      label: 'AD',
      fromStatus: STATUSES.HOD_APPROVED,
      pendingDetail: 'Waiting for AD (Associate Dean) approval',
      approvedDetail: (event) => `Approved by Associate Dean (AD) ${event.actor_name}`,
    },
    {
      key: 'dean',
      label: 'Dean',
      fromStatus: STATUSES.AD_APPROVED,
      pendingDetail: 'Waiting for Dean approval',
      approvedDetail: (event) => `Final approval by Dean ${event.actor_name}`,
    },
  ];

  const nodes = decisionNodes.map((stage) => {
    const event = findDecision(stage.fromStatus);

    if (event && event.action === HISTORY_ACTIONS.REJECT) {
      return {
        key: stage.key,
        label: stage.label,
        state: 'rejected',
        at: event.created_at,
        formattedAt: formatIST(event.created_at),
        detail: `Rejected by ${event.actor_name}: ${event.note || 'No reason given'}`,
      };
    }

    if (event && event.action === HISTORY_ACTIONS.APPROVE) {
      return {
        key: stage.key,
        label: stage.label,
        state: 'done',
        at: event.created_at,
        formattedAt: formatIST(event.created_at),
        detail: stage.approvedDetail(event),
      };
    }

    return {
      key: stage.key,
      label: stage.label,
      state: 'pending',
      at: null,
      formattedAt: '',
      detail: stage.pendingDetail,
    };
  });

  const deanApproval = findDecision(STATUSES.AD_APPROVED);
  if (deanApproval && deanApproval.action === HISTORY_ACTIONS.APPROVE) {
    nodes.push({
      key: 'ready',
      label: 'Ready',
      state: 'done',
      at: deanApproval.created_at,
      formattedAt: formatIST(deanApproval.created_at),
      detail: 'Certificate is Ready for collection',
    });
  } else {
    nodes.push({
      key: 'ready',
      label: 'Ready',
      state: 'pending',
      at: null,
      formattedAt: '',
      detail: 'Waiting for final approval',
    });
  }

  const collectEvent = history.find((item) => item.action === HISTORY_ACTIONS.COLLECT);
  if (collectEvent) {
    nodes.push({
      key: 'collected',
      label: 'Collected',
      state: 'done',
      at: collectEvent.created_at,
      formattedAt: formatIST(collectEvent.created_at),
      detail: `Collected from office (received by ${collectEvent.actor_name})`,
    });
  } else {
    nodes.push({
      key: 'collected',
      label: 'Collected',
      state: 'pending',
      at: null,
      formattedAt: '',
      detail: 'Not collected yet',
    });
  }

  return nodes;
}

function buildStatusPayload(request, history = listHistory(request.id)) {
  const isRejected = request.status === STATUSES.REJECTED;
  return {
    id: request.id,
    requestNo: request.request_no,
    status: request.status,
    statusLabel: STATUS_LABELS[request.status] || request.status,
    timeline: buildTimeline(request, history),
    rejectionReason: isRejected ? request.rejection_reason : null,
    rejectionAt: isRejected ? formatIST(request.rejected_at) : '',
    readyMessage: request.status === STATUSES.DEAN_APPROVED ? READY_MESSAGE : null,
    isTerminal: TERMINAL_STATUSES.includes(request.status),
    lastUpdated: formatIST(request.updated_at),
  };
}

// ---------------------------------------------------------------------------
// Staff side (mentor, HOD, AD, Dean)
// ---------------------------------------------------------------------------

function assertStaffActor(actor) {
  if (!actor || !STAFF_ROLES.includes(actor.role)) {
    throw new HttpError(403, 'Only mentor, HOD, AD or Dean can use staff features.');
  }
}

function assertHodDepartment(request, actor) {
  if (actor.role === ROLES.HOD && request.department_id !== actor.department_id) {
    throw new HttpError(403, 'You can only access requests from your own department.');
  }
}

function getStaffPendingRequests(actor) {
  if (!actor || !STAFF_ROLES.includes(actor.role)) return [];

  let statuses = [];
  if (actor.role === ROLES.MENTOR) {
    statuses = [STATUSES.SUBMITTED, STATUSES.DEAN_APPROVED];
  } else if (actor.role === ROLES.HOD) {
    statuses = [STATUSES.MENTOR_APPROVED];
  } else if (actor.role === ROLES.AD) {
    statuses = [STATUSES.HOD_APPROVED];
  } else if (actor.role === ROLES.DEAN) {
    statuses = [STATUSES.AD_APPROVED];
  }

  const placeholders = statuses.map(() => '?').join(', ');
  const params = [...statuses];
  let sql = `${REQUEST_SELECT} WHERE r.status IN (${placeholders})`;

  if (actor.role === ROLES.HOD) {
    sql += ' AND r.department_id = ?';
    params.push(actor.department_id);
  }

  sql += ' ORDER BY r.last_action_at ASC, r.id ASC';
  return db.prepare(sql).all(...params);
}

function getStaffRequest(requestId, actor) {
  assertStaffActor(actor);
  const request = getRequestRow(requestId);
  if (!request) {
    throw new HttpError(404, 'Request not found.');
  }
  assertHodDepartment(request, actor);
  return request;
}

function getAllowedActions(request, actor) {
  const none = (reason = '') => ({
    canApprove: false,
    canReject: false,
    canCollect: false,
    approveLabel: '',
    reason,
  });

  if (!request || !actor || !STAFF_ROLES.includes(actor.role)) return none();
  if (actor.role === ROLES.HOD && request.department_id !== actor.department_id) {
    return none('This file belongs to another department.');
  }
  if (TERMINAL_STATUSES.includes(request.status)) {
    return none('This request is already closed.');
  }

  if (request.status === STATUSES.DEAN_APPROVED) {
    if (actor.role === COLLECT_ROLE) {
      return {
        canApprove: false,
        canReject: false,
        canCollect: true,
        approveLabel: '',
        reason: '',
      };
    }
    return none('This request is Ready. Only the Mentor can mark it as Collected.');
  }

  const rule = STAGE_RULES[request.status];
  if (!rule) return none();
  if (rule.role === actor.role) {
    return {
      canApprove: true,
      canReject: true,
      canCollect: false,
      approveLabel: rule.approveLabel,
      reason: '',
    };
  }
  return none(`Waiting for ${ROLE_LABELS[rule.role]} action at this stage.`);
}

function getNotificationContent(nextStatus, requestNo, rejectionReason) {
  switch (nextStatus) {
    case STATUSES.MENTOR_APPROVED:
      return {
        title: 'Moved to HOD',
        message: `Your request ${requestNo} was approved by the Mentor and sent to the HOD.`,
      };
    case STATUSES.HOD_APPROVED:
      return {
        title: 'Moved to AD',
        message: `Your request ${requestNo} was approved by the HOD and sent to the Associate Dean (AD).`,
      };
    case STATUSES.AD_APPROVED:
      return {
        title: 'Moved to Dean',
        message: `Your request ${requestNo} was approved by the Associate Dean (AD) and sent to the Dean.`,
      };
    case STATUSES.DEAN_APPROVED:
      return {
        title: 'Certificate is Ready',
        message: READY_MESSAGE, // exact message requested: "Your certificate is ready. Please come and collect it."
      };
    case STATUSES.REJECTED:
      return {
        title: 'Request rejected',
        message: `Your request ${requestNo} was rejected. Reason: ${rejectionReason}`,
      };
    case STATUSES.COLLECTED:
      return {
        title: 'Certificate collected',
        message: `Your request ${requestNo} has been marked as collected.`,
      };
    default:
      return {
        title: 'Request updated',
        message: `Your request ${requestNo} was updated.`,
      };
  }
}

// action is one of APPROVE, REJECT, COLLECT.
// Returns the updated request row, or throws HttpError (400 / 403 / 404 / 409).
function act(requestId, actor, action, payload = {}) {
  assertStaffActor(actor);
  if (![HISTORY_ACTIONS.APPROVE, HISTORY_ACTIONS.REJECT, HISTORY_ACTIONS.COLLECT].includes(action)) {
    throw new HttpError(400, 'Invalid action.');
  }

  const now = nowIso();

  return withTransaction(() => {
    const request = getRequestRow(requestId);
    if (!request) {
      throw new HttpError(404, 'Request not found.');
    }
    assertHodDepartment(request, actor);

    const fromStatus = request.status;
    // Collected and Rejected are final: no action of any kind is allowed.
    if (TERMINAL_STATUSES.includes(fromStatus)) {
      throw new HttpError(409, 'This request is already closed.');
    }
    let nextStatus = null;
    let note = null;

    if (action === HISTORY_ACTIONS.COLLECT) {
      if (actor.role !== COLLECT_ROLE) {
        throw new HttpError(403, 'Only the Mentor can mark a request as collected.');
      }
      if (fromStatus !== STATUSES.DEAN_APPROVED) {
        throw new HttpError(409, 'Only Ready requests can be marked as collected.');
      }

      nextStatus = STATUSES.COLLECTED;
      const info = db
        .prepare(
          `UPDATE certificate_requests
           SET status = ?, collected_at = ?, collected_by = ?,
               last_action_at = ?, last_reminded_at = NULL, updated_at = ?
           WHERE id = ? AND status = ?`
        )
        .run(nextStatus, now, actor.id, now, now, request.id, fromStatus);
      if (Number(info.changes) !== 1) {
        throw new HttpError(409, 'This request was already updated. Please refresh and try again.');
      }
    } else {
      const rule = STAGE_RULES[fromStatus];
      if (!rule) {
        throw new HttpError(409, 'This request is already approved and waiting for collection.');
      }

      // Do not let another role act (even if the request id is guessed).
      if (rule.role !== actor.role) {
        throw new HttpError(403, `Only the ${ROLE_LABELS[rule.role]} can act on this request at this stage.`);
      }

      if (action === HISTORY_ACTIONS.REJECT) {
        const reason = clean(payload.reason);
        if (!reason) {
          throw new HttpError(400, 'Rejection reason is required.');
        }
        if (reason.length > MAX_REASON_LENGTH) {
          throw new HttpError(400, `Rejection reason must be ${MAX_REASON_LENGTH} characters or less.`);
        }

        nextStatus = STATUSES.REJECTED;
        note = reason;
        const info = db
          .prepare(
            `UPDATE certificate_requests
             SET status = ?, rejection_reason = ?, rejected_by = ?, rejected_at = ?,
                 last_action_at = ?, last_reminded_at = NULL, updated_at = ?
             WHERE id = ? AND status = ?`
          )
          .run(nextStatus, reason, actor.id, now, now, now, request.id, fromStatus);
        if (Number(info.changes) !== 1) {
          throw new HttpError(409, 'This request was already updated. Please refresh and try again.');
        }
      } else {
        // APPROVE: the next status always comes from the stage rule, never from user input.
        nextStatus = rule.nextStatus;
        const info = db
          .prepare(
            `UPDATE certificate_requests
             SET status = ?, last_action_at = ?, last_reminded_at = NULL, updated_at = ?
             WHERE id = ? AND status = ?`
          )
          .run(nextStatus, now, now, request.id, fromStatus);
        if (Number(info.changes) !== 1) {
          throw new HttpError(409, 'This request was already updated. Please refresh and try again.');
        }
      }
    }

    db.prepare(
      `INSERT INTO request_history
         (request_id, action, from_status, to_status, actor_id, actor_role, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(request.id, action, fromStatus, nextStatus, actor.id, actor.role, note, now);

    const notification = getNotificationContent(
      nextStatus,
      request.request_no,
      action === HISTORY_ACTIONS.REJECT ? note : null
    );
    createNotification({
      userId: request.student_id,
      requestId: request.id,
      type: NOTIFICATION_TYPES.STATUS_UPDATE,
      title: notification.title,
      message: notification.message,
      createdAt: now,
    });

    return getRequestRow(request.id);
  });
}

// ---------------------------------------------------------------------------
// Scanner / desk receipt
// ---------------------------------------------------------------------------

// Accepts a full QR URL, a raw QR token, a request number (CERT-2026-0001) or numeric id.
function findRequestByScanCode(rawCode) {
  let candidate = clean(rawCode);
  if (!candidate || candidate.length > 500) return null;

  const scanPos = candidate.toLowerCase().indexOf('/scan/');
  if (scanPos !== -1) {
    candidate = candidate.slice(scanPos + '/scan/'.length);
  }
  candidate = candidate.split(/[?#]/)[0].replace(/\/+$/, '').trim();

  if (!candidate) return null;

  if (/^\d{1,9}$/.test(candidate)) {
    return getRequestRow(Number(candidate));
  }

  if (/^CERT-\d{4}-\d{1,9}$/i.test(candidate)) {
    const row = db
      .prepare('SELECT id FROM certificate_requests WHERE request_no = ?')
      .get(candidate.toUpperCase());
    return row ? getRequestRow(row.id) : null;
  }

  if (/^[A-Za-z0-9_-]{10,200}$/.test(candidate)) {
    const row = db.prepare('SELECT id FROM certificate_requests WHERE qr_token = ?').get(candidate);
    return row ? getRequestRow(row.id) : null;
  }

  return null;
}

// Records that the physical file reached this staff desk. Does not change the stage.
function recordDeskScan(requestId, actor) {
  assertStaffActor(actor);
  const now = nowIso();

  return withTransaction(() => {
    const request = getRequestRow(requestId);
    if (!request) {
      throw new HttpError(404, 'Request not found.');
    }
    assertHodDepartment(request, actor);

    db.prepare(
      `INSERT INTO request_history
         (request_id, action, from_status, to_status, actor_id, actor_role, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      request.id,
      HISTORY_ACTIONS.SCAN,
      request.status,
      request.status,
      actor.id,
      actor.role,
      `File received at ${ROLE_LABELS[actor.role]} desk`,
      now
    );

    return getRequestRow(request.id);
  });
}

function scanRequestForStaff(rawCode, actor) {
  assertStaffActor(actor);
  if (!clean(rawCode)) {
    throw new HttpError(400, 'Please scan a QR code or enter a request ID.');
  }
  const request = findRequestByScanCode(rawCode);
  if (!request) {
    throw new HttpError(404, 'No request found for that QR code or request ID.');
  }
  assertHodDepartment(request, actor);
  return recordDeskScan(request.id, actor);
}

// Public verification page: lookup only by the unguessable token.
function getPublicRequestByToken(token) {
  const value = clean(token);
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(value)) return null;
  const row = db.prepare('SELECT id FROM certificate_requests WHERE qr_token = ?').get(value);
  return row ? getRequestRow(row.id) : null;
}

// ---------------------------------------------------------------------------
// Admin queries
// ---------------------------------------------------------------------------

function getAdminRequest(requestId) {
  const request = getRequestRow(requestId);
  if (!request) {
    throw new HttpError(404, 'Request not found.');
  }
  return request;
}

function getAdminCounts() {
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN status IN ('SUBMITTED', 'MENTOR_APPROVED', 'HOD_APPROVED', 'AD_APPROVED') THEN 1 ELSE 0 END), 0) AS pending,
         COALESCE(SUM(CASE WHEN status = 'DEAN_APPROVED' THEN 1 ELSE 0 END), 0) AS ready,
         COALESCE(SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END), 0) AS rejected,
         COALESCE(SUM(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END), 0) AS collected
       FROM certificate_requests`
    )
    .get();

  return {
    total: Number(row.total) || 0,
    pending: Number(row.pending) || 0,
    ready: Number(row.ready) || 0,
    rejected: Number(row.rejected) || 0,
    collected: Number(row.collected) || 0,
  };
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function buildAdminFilter(filters = {}) {
  const where = [];
  const params = [];

  const q = clean(filters.q);
  if (q) {
    const like = `%${escapeLike(q.slice(0, 100))}%`;
    const parts = [
      "r.request_no LIKE ? ESCAPE '\\'",
      "u.name LIKE ? ESCAPE '\\'",
      "u.roll_no LIKE ? ESCAPE '\\'",
      "u.email LIKE ? ESCAPE '\\'",
      "r.purpose LIKE ? ESCAPE '\\'",
    ];
    const qParams = [like, like, like, like, like];
    if (/^\d{1,9}$/.test(q)) {
      parts.push('r.id = ?');
      qParams.push(Number(q));
    }
    where.push(`(${parts.join(' OR ')})`);
    params.push(...qParams);
  }

  const status = clean(filters.status);
  if (Object.values(STATUSES).includes(status)) {
    where.push('r.status = ?');
    params.push(status);
  }

  const departmentText = clean(filters.department_id);
  if (/^\d{1,9}$/.test(departmentText) && Number(departmentText) > 0) {
    where.push('r.department_id = ?');
    params.push(Number(departmentText));
  }

  const type = clean(filters.type);
  if (Object.values(CERTIFICATE_TYPES).includes(type)) {
    where.push('r.certificate_type = ?');
    params.push(type);
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

function getAdminRequests(filters = {}, options = {}) {
  const { whereSql, params } = buildAdminFilter(filters);
  const limit = options.limit === undefined ? 200 : options.limit;

  let sql = `${REQUEST_SELECT} ${whereSql} ORDER BY r.created_at DESC, r.id DESC`;
  const finalParams = [...params];

  if (Number.isInteger(limit) && limit > 0) {
    sql += ' LIMIT ?';
    finalParams.push(limit);
  }

  return db.prepare(sql).all(...finalParams);
}

function getActiveRequestsForDemo() {
  const placeholders = REMINDER_STATUSES.map(() => '?').join(', ');
  return db
    .prepare(
      `${REQUEST_SELECT}
       WHERE r.status IN (${placeholders})
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 100`
    )
    .all(...REMINDER_STATUSES);
}

// Average time (in hours) spent at Mentor, HOD, AD and Dean desks before a decision.
function getDeskWaitAverages() {
  const rows = db
    .prepare(
      `SELECT request_id, action, from_status, created_at
       FROM request_history
       WHERE action IN ('SUBMIT', 'APPROVE', 'REJECT', 'COLLECT')
       ORDER BY request_id ASC, id ASC`
    )
    .all();

  const lastStageTime = new Map();
  const totals = {
    mentor: { sumMs: 0, count: 0 },
    hod: { sumMs: 0, count: 0 },
    ad: { sumMs: 0, count: 0 },
    dean: { sumMs: 0, count: 0 },
  };

  const deskByFromStatus = {
    [STATUSES.SUBMITTED]: 'mentor',
    [STATUSES.MENTOR_APPROVED]: 'hod',
    [STATUSES.HOD_APPROVED]: 'ad',
    [STATUSES.AD_APPROVED]: 'dean',
  };

  for (const row of rows) {
    const timeMs = new Date(row.created_at).getTime();
    if (Number.isNaN(timeMs)) continue;

    if (row.action === HISTORY_ACTIONS.SUBMIT) {
      lastStageTime.set(row.request_id, timeMs);
      continue;
    }

    if (row.action === HISTORY_ACTIONS.APPROVE || row.action === HISTORY_ACTIONS.REJECT) {
      const desk = deskByFromStatus[row.from_status];
      const enteredAt = lastStageTime.get(row.request_id);
      if (desk && enteredAt !== undefined && timeMs >= enteredAt) {
        totals[desk].sumMs += timeMs - enteredAt;
        totals[desk].count += 1;
      }
    }

    lastStageTime.set(row.request_id, timeMs);
  }

  const toHours = (entry) => {
    if (!entry.count) return 0;
    return Math.round((entry.sumMs / entry.count / (60 * 60 * 1000)) * 100) / 100;
  };

  return [
    { key: 'mentor', label: 'Mentor', hours: toHours(totals.mentor) },
    { key: 'hod', label: 'HOD', hours: toHours(totals.hod) },
    { key: 'ad', label: 'AD', hours: toHours(totals.ad) },
    { key: 'dean', label: 'Dean', hours: toHours(totals.dean) },
  ];
}

function getHolderLabel(request) {
  switch (request.status) {
    case STATUSES.SUBMITTED:
      return 'Mentor';
    case STATUSES.MENTOR_APPROVED:
      return `HOD (${request.department_code || 'Department'})`;
    case STATUSES.HOD_APPROVED:
      return 'Associate Dean (AD)';
    case STATUSES.AD_APPROVED:
      return 'Dean';
    case STATUSES.DEAN_APPROVED:
      return 'Mentor (Ready for collection)';
    case STATUSES.COLLECTED:
      return 'Collected';
    case STATUSES.REJECTED:
      return 'Rejected';
    default:
      return 'Unknown';
  }
}

// Active requests that have not moved for STUCK_DAYS (default 3) days.
function getStuckRequests(now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const cutoff = new Date(nowDate.getTime() - STUCK_DAYS * DAY_MS).toISOString();
  const placeholders = REMINDER_STATUSES.map(() => '?').join(', ');

  const rows = db
    .prepare(
      `${REQUEST_SELECT}
       WHERE r.status IN (${placeholders})
         AND r.last_action_at <= ?
       ORDER BY r.last_action_at ASC, r.id ASC`
    )
    .all(...REMINDER_STATUSES, cutoff);

  return rows.map((row) => ({
    ...row,
    holder: getHolderLabel(row),
    daysWaiting: Math.max(0, Math.floor(diffInDays(row.last_action_at, nowDate))),
  }));
}

module.exports = {
  // student
  createRequest,
  listRequestsForStudent,
  getRequestForStudent,
  buildTimeline,
  buildStatusPayload,
  listHistory,
  // staff
  getStaffPendingRequests,
  getStaffRequest,
  getAllowedActions,
  act,
  findRequestByScanCode,
  recordDeskScan,
  scanRequestForStaff,
  // public
  getPublicRequestByToken,
  // admin
  getAdminRequest,
  getAdminCounts,
  getAdminRequests,
  getActiveRequestsForDemo,
  getDeskWaitAverages,
  getHolderLabel,
  getStuckRequests,
  // helpers for reminder service / tests
  getRequestRow,
};
