// Central place for fixed values shared across the app.

const ROLES = Object.freeze({
  STUDENT: 'student',
  CLERK: 'clerk',
  HOD: 'hod',
  PRINCIPAL: 'principal',
  ADMIN: 'admin',
});

const STAFF_ROLES = Object.freeze([ROLES.CLERK, ROLES.HOD, ROLES.PRINCIPAL]);
const MANAGEABLE_STAFF_ROLES = Object.freeze([ROLES.CLERK, ROLES.HOD, ROLES.PRINCIPAL, ROLES.ADMIN]);

const ROLE_LABELS = Object.freeze({
  [ROLES.STUDENT]: 'Student',
  [ROLES.CLERK]: 'Clerk',
  [ROLES.HOD]: 'HOD',
  [ROLES.PRINCIPAL]: 'Principal',
  [ROLES.ADMIN]: 'Admin',
});

// Where each role lands after login.
const ROLE_HOME = Object.freeze({
  [ROLES.STUDENT]: '/student/dashboard',
  [ROLES.CLERK]: '/clerk/dashboard',
  [ROLES.HOD]: '/hod/dashboard',
  [ROLES.PRINCIPAL]: '/principal/dashboard',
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
  CLERK_APPROVED: 'CLERK_APPROVED',
  HOD_APPROVED: 'HOD_APPROVED',
  PRINCIPAL_APPROVED: 'PRINCIPAL_APPROVED',
  COLLECTED: 'COLLECTED',
  REJECTED: 'REJECTED',
});

// PRINCIPAL_APPROVED is shown as "Ready" to users.
const STATUS_LABELS = Object.freeze({
  [STATUSES.SUBMITTED]: 'Submitted',
  [STATUSES.CLERK_APPROVED]: 'Clerk Approved',
  [STATUSES.HOD_APPROVED]: 'HOD Approved',
  [STATUSES.PRINCIPAL_APPROVED]: 'Ready',
  [STATUSES.COLLECTED]: 'Collected',
  [STATUSES.REJECTED]: 'Rejected',
});

// Who can approve/reject at each waiting stage, and where approval sends it.
const STAGE_RULES = Object.freeze({
  [STATUSES.SUBMITTED]: {
    role: ROLES.CLERK,
    nextStatus: STATUSES.CLERK_APPROVED,
    approveLabel: 'Approve & send to HOD',
  },
  [STATUSES.CLERK_APPROVED]: {
    role: ROLES.HOD,
    nextStatus: STATUSES.HOD_APPROVED,
    approveLabel: 'Approve & send to Principal',
  },
  [STATUSES.HOD_APPROVED]: {
    role: ROLES.PRINCIPAL,
    nextStatus: STATUSES.PRINCIPAL_APPROVED,
    approveLabel: 'Approve & mark Ready',
  },
});

// After principal approval, only the clerk can mark the request as collected.
const COLLECT_ROLE = ROLES.CLERK;

const ACTIVE_STATUSES = Object.freeze([
  STATUSES.SUBMITTED,
  STATUSES.CLERK_APPROVED,
  STATUSES.HOD_APPROVED,
  STATUSES.PRINCIPAL_APPROVED,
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
