// Central place for values shared across the app.
// Keeping them here avoids spelling mistakes in different files.

const ROLES = Object.freeze({
  STUDENT: 'student',
  CLERK: 'clerk',
  HOD: 'hod',
  PRINCIPAL: 'principal',
  ADMIN: 'admin',
});

const ROLE_LABELS = Object.freeze({
  [ROLES.STUDENT]: 'Student',
  [ROLES.CLERK]: 'Clerk',
  [ROLES.HOD]: 'HOD',
  [ROLES.PRINCIPAL]: 'Principal',
  [ROLES.ADMIN]: 'Admin',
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

const HISTORY_ACTIONS = Object.freeze({
  SUBMIT: 'SUBMIT',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  COLLECT: 'COLLECT',
});

const NOTIFICATION_TYPES = Object.freeze({
  STATUS_UPDATE: 'STATUS_UPDATE',
  REMINDER: 'REMINDER',
});

const REMINDER_AFTER_DAYS = Number(process.env.REMINDER_DAYS) || 3;
const REMINDER_CRON = process.env.REMINDER_CRON || '0 9 * * *';

module.exports = {
  ROLES,
  ROLE_LABELS,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABELS,
  STATUSES,
  STATUS_LABELS,
  HISTORY_ACTIONS,
  NOTIFICATION_TYPES,
  REMINDER_AFTER_DAYS,
  REMINDER_CRON,
};
