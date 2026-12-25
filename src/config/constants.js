// Central place for fixed values shared across the app.

const ROLES = Object.freeze({
  STUDENT: 'student',
  MENTOR: 'mentor',
  HOD: 'hod',
  AD: 'ad',
  DEAN: 'dean',
  ADMIN: 'admin',
});

const STAFF_ROLES = Object.freeze([ROLES.MENTOR, ROLES.HOD, ROLES.AD, ROLES.DEAN]);
const MANAGEABLE_STAFF_ROLES = Object.freeze([
  ROLES.MENTOR,
  ROLES.HOD,
  ROLES.AD,
  ROLES.DEAN,
  ROLES.ADMIN,
]);

const ROLE_LABELS = Object.freeze({
  [ROLES.STUDENT]: 'Student',
  [ROLES.MENTOR]: 'Mentor',
  [ROLES.HOD]: 'HOD',
  [ROLES.AD]: 'Associate Dean (AD)',
  [ROLES.DEAN]: 'Dean',
  [ROLES.ADMIN]: 'Admin',
});

// Where each role lands after login.
const ROLE_HOME = Object.freeze({
  [ROLES.STUDENT]: '/student/dashboard',
  [ROLES.MENTOR]: '/mentor/dashboard',
  [ROLES.HOD]: '/hod/dashboard',
  [ROLES.AD]: '/ad/dashboard',
  [ROLES.DEAN]: '/dean/dashboard',
  [ROLES.ADMIN]: '/admin/dashboard',
});

const CERTIFICATE_TYPES = Object.freeze({
  BONAFIDE: 'BONAFIDE',
  TRANSFER_CERTIFICATE: 'TRANSFER_CERTIFICATE',
  COURSE_COMPLETION: 'COURSE_COMPLETION',
});

const CERTIFICATE_TYPE_LABELS = Object.freeze({
  [CERTIFICATE_TYPES.BONAFIDE]: 'Bonafide Certificate',
  [CERTIFICATE_TYPES.TRANSFER_CERTIFICATE]: 'Transfer Certificate',
  [CERTIFICATE_TYPES.COURSE_COMPLETION]: 'Course Completion Certificate',
});

const STATUSES = Object.freeze({
  SUBMITTED: 'SUBMITTED',
  MENTOR_APPROVED: 'MENTOR_APPROVED',
  HOD_APPROVED: 'HOD_APPROVED',
  AD_APPROVED: 'AD_APPROVED',
  DEAN_APPROVED: 'DEAN_APPROVED',
  COLLECTED: 'COLLECTED',
  REJECTED: 'REJECTED',
});

// DEAN_APPROVED is shown as "Ready" to users.
const STATUS_LABELS = Object.freeze({
  [STATUSES.SUBMITTED]: 'Submitted',
  [STATUSES.MENTOR_APPROVED]: 'Mentor Approved',
  [STATUSES.HOD_APPROVED]: 'HOD Approved',
  [STATUSES.AD_APPROVED]: 'AD Approved',
  [STATUSES.DEAN_APPROVED]: 'Ready',
  [STATUSES.COLLECTED]: 'Collected',
  [STATUSES.REJECTED]: 'Rejected',
});

// Who can approve/reject at each waiting stage, and where approval sends it.
// Exact order: Mentor -> HOD -> AD (Associate Dean) -> Dean.
const STAGE_RULES = Object.freeze({
  [STATUSES.SUBMITTED]: {
    role: ROLES.MENTOR,
    nextStatus: STATUSES.MENTOR_APPROVED,
    approveLabel: 'Approve & send to HOD',
  },
  [STATUSES.MENTOR_APPROVED]: {
    role: ROLES.HOD,
    nextStatus: STATUSES.HOD_APPROVED,
    approveLabel: 'Approve & send to AD',
  },
  [STATUSES.HOD_APPROVED]: {
    role: ROLES.AD,
    nextStatus: STATUSES.AD_APPROVED,
    approveLabel: 'Approve & send to Dean',
  },
  [STATUSES.AD_APPROVED]: {
    role: ROLES.DEAN,
    nextStatus: STATUSES.DEAN_APPROVED,
    approveLabel: 'Approve & mark Ready',
  },
});

// After the Dean approves, only the Mentor can mark the request as collected.
const COLLECT_ROLE = ROLES.MENTOR;

const ACTIVE_STATUSES = Object.freeze([
  STATUSES.SUBMITTED,
  STATUSES.MENTOR_APPROVED,
  STATUSES.HOD_APPROVED,
  STATUSES.AD_APPROVED,
  STATUSES.DEAN_APPROVED,
]);

const REMINDER_STATUSES = ACTIVE_STATUSES;

const TERMINAL_STATUSES = Object.freeze([STATUSES.COLLECTED, STATUSES.REJECTED]);

const HISTORY_ACTIONS = Object.freeze({
  SUBMIT: 'SUBMIT',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  COLLECT: 'COLLECT',
  SCAN: 'SCAN',
});

const HISTORY_ACTION_LABELS = Object.freeze({
  SUBMIT: 'Submitted',
  APPROVE: 'Approved',
  REJECT: 'Rejected',
  COLLECT: 'Collected',
  SCAN: 'File reached desk',
});

const NOTIFICATION_TYPES = Object.freeze({
  STATUS_UPDATE: 'STATUS_UPDATE',
  REMINDER: 'REMINDER',
});

const READY_MESSAGE = 'Your certificate is ready. Please come and collect it.';

module.exports = {
  ROLES,
  STAFF_ROLES,
  MANAGEABLE_STAFF_ROLES,
  ROLE_LABELS,
  ROLE_HOME,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABELS,
  STATUSES,
  STATUS_LABELS,
  STAGE_RULES,
  COLLECT_ROLE,
  ACTIVE_STATUSES,
  REMINDER_STATUSES,
  TERMINAL_STATUSES,
  HISTORY_ACTIONS,
  HISTORY_ACTION_LABELS,
  NOTIFICATION_TYPES,
  READY_MESSAGE,
};
