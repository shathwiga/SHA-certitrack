// Admin pages: dashboard, search/filter, CSV export, staff accounts, demo buttons.

const requestService = require('../services/requestService');
const userService = require('../services/userService');
const reminderService = require('../services/reminderService');
const {
  ROLES,
  ROLE_LABELS,
  MANAGEABLE_STAFF_ROLES,
  STATUSES,
  STATUS_LABELS,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABELS,
} = require('../config/constants');
const { STUCK_DAYS } = require('../config/config');
const HttpError = require('../utils/httpError');
const { parseId } = require('../utils/validation');
const { setFlash } = require('../utils/flash');
const { formatIST } = require('../utils/time');
const { toCsv } = require('../utils/csv');

function readString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseFilters(query = {}) {
  const status = readString(query.status);
  const type = readString(query.type);
  const departmentId = readString(query.department_id);

  return {
    q: readString(query.q).slice(0, 100),
    status: Object.values(STATUSES).includes(status) ? status : '',
    type: Object.values(CERTIFICATE_TYPES).includes(type) ? type : '',
    department_id:
      /^\d{1,9}$/.test(departmentId) && Number(departmentId) > 0 ? departmentId : '',
  };
}

function toQueryString(filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

function dashboard(req, res) {
  const filters = parseFilters(req.query);
  const now = new Date();

  const counts = requestService.getAdminCounts();
  const waitAverages = requestService.getDeskWaitAverages();
  const stuck = requestService.getStuckRequests(now);
  const requests = requestService.getAdminRequests(filters, { limit: 200 });
  const activeRequests = requestService.getActiveRequestsForDemo();

  res.render('admin/dashboard', {
    title: 'Admin Dashboard | SHA CertiTrack',
    counts,
    chart: {
      labels: waitAverages.map((item) => item.label),
      hours: waitAverages.map((item) => item.hours),
    },
    stuck,
    requests,
    filters,
    queryString: toQueryString(filters),
    activeRequests,
    statuses: Object.values(STATUSES).map((value) => ({ value, label: STATUS_LABELS[value] })),
    certificateTypes: Object.values(CERTIFICATE_TYPES).map((value) => ({
      value,
      label: CERTIFICATE_TYPE_LABELS[value],
    })),
    departments: userService.listDepartments(),
    stuckDays: STUCK_DAYS,
    demoDays: STUCK_DAYS + 1,
    pageScripts: ['/vendor/chart.js/chart.umd.min.js', '/js/charts.js'],
  });
}

function exportCsv(req, res) {
  const filters = parseFilters(req.query);
  const rows = requestService.getAdminRequests(filters, { limit: null });

  const headers = [
    'Request No',
    'Student Name',
    'Roll No',
    'Student Email',
    'Department',
    'Certificate Type',
    'Status',
    'Reason / Purpose',
    'Submitted At (IST)',
    'Last Action At (IST)',
    'Rejection Reason',
    'Collected At (IST)',
  ];

  const dataRows = rows.map((row) => [
    row.request_no,
    row.student_name,
    row.student_roll_no,
    row.student_email,
    row.department_code,
    CERTIFICATE_TYPE_LABELS[row.certificate_type] || row.certificate_type,
    STATUS_LABELS[row.status] || row.status,
    row.purpose,
    formatIST(row.created_at),
    formatIST(row.last_action_at),
    row.rejection_reason || '',
    row.collected_at ? formatIST(row.collected_at) : '',
  ]);

  const csv = toCsv(headers, dataRows);
  const fileName = `certitrack-requests-${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  // BOM helps Excel open UTF-8 CSV files correctly.
  res.send(`\uFEFF${csv}`);
}

function requestDetail(req, res, next) {
  try {
    const requestId = parseId(req.params.id, 'Request not found.');
    const request = requestService.getAdminRequest(requestId);
    const history = requestService.listHistory(request.id);
    const timeline = requestService.buildTimeline(request, history);

    return res.render('admin/request-detail', {
      title: `${request.request_no} | Admin | SHA CertiTrack`,
      request,
      history,
      timeline,
    });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// Staff account management
// ---------------------------------------------------------------------------

function staffFormData() {
  return {
    departments: userService.listDepartments(),
    roles: MANAGEABLE_STAFF_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })),
  };
}

function valuesFromStaff(staff) {
  return {
    name: staff.name,
    email: staff.email,
    role: staff.role,
    departmentId: staff.department_id ? String(staff.department_id) : '',
  };
}

function staffList(req, res) {
  res.render('admin/staff-list', {
    title: 'Staff Accounts | SHA CertiTrack',
    staffMembers: userService.listStaff(),
  });
}

function newStaffForm(req, res) {
  res.render('admin/staff-form', {
    title: 'Add Staff Account | SHA CertiTrack',
    mode: 'create',
    staff: null,
    values: { name: '', email: '', role: 'mentor', departmentId: '' },
    formAction: '/admin/staff',
    formError: null,
    ...staffFormData(),
  });
}

function createStaff(req, res, next) {
  const values = {
    name: String(req.body.name || '').trim(),
    email: String(req.body.email || '').trim(),
    role: String(req.body.role || ''),
    departmentId: String(req.body.department_id || ''),
  };

  try {
    const staff = userService.createStaff({
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      role: req.body.role,
      departmentId: req.body.department_id,
    });
    setFlash(req, 'success', `Staff account created for ${staff.name}.`);
    return res.redirect('/admin/staff');
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) {
      return res.status(400).render('admin/staff-form', {
        title: 'Add Staff Account | SHA CertiTrack',
        mode: 'create',
        staff: null,
        values,
        formAction: '/admin/staff',
        formError: err.message,
        ...staffFormData(),
      });
    }
    return next(err);
  }
}

function editStaffForm(req, res, next) {
  try {
    const staffId = parseId(req.params.id, 'Staff account not found.');
    const staff = userService.getStaffById(staffId);

    return res.render('admin/staff-form', {
      title: `Edit ${staff.name} | SHA CertiTrack`,
      mode: 'edit',
      staff,
      values: valuesFromStaff(staff),
      formAction: `/admin/staff/${staff.id}`,
      formError: null,
      ...staffFormData(),
    });
  } catch (err) {
    return next(err);
  }
}

function updateStaff(req, res, next) {
  let staffId;
  try {
    staffId = parseId(req.params.id, 'Staff account not found.');
  } catch (err) {
    return next(err);
  }

  const values = {
    name: String(req.body.name || '').trim(),
    email: String(req.body.email || '').trim(),
    role: String(req.body.role || ''),
    departmentId: String(req.body.department_id || ''),
  };

  try {
    const staff = userService.updateStaff(
      staffId,
      {
        name: req.body.name,
        email: req.body.email,
        role: req.body.role,
        departmentId: req.body.department_id,
        password: req.body.password,
      },
      req.user.id
    );
    setFlash(req, 'success', `Staff account updated for ${staff.name}.`);
    return res.redirect('/admin/staff');
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) {
      let existingStaff = null;
      try {
        existingStaff = userService.getStaffById(staffId);
      } catch (lookupErr) {
        return next(lookupErr);
      }
      return res.status(400).render('admin/staff-form', {
        title: `Edit ${existingStaff.name} | SHA CertiTrack`,
        mode: 'edit',
        staff: existingStaff,
        values,
        formAction: `/admin/staff/${existingStaff.id}`,
        formError: err.message,
        ...staffFormData(),
      });
    }
    return next(err);
  }
}

function toggleStaff(req, res, next) {
  try {
    const staffId = parseId(req.params.id, 'Staff account not found.');
    const staff = userService.toggleStaffActive(staffId, req.user.id);
    setFlash(
      req,
      'success',
      `${staff.name} is now ${staff.is_active ? 'active' : 'disabled'}.`
    );
    return res.redirect('/admin/staff');
  } catch (err) {
    if (err instanceof HttpError && (err.status === 400 || err.status === 404)) {
      setFlash(req, 'danger', err.message);
      return res.redirect('/admin/staff');
    }
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// Reminder + demo helpers (admin only)
// ---------------------------------------------------------------------------

function runReminders(req, res, next) {
  try {
    const result = reminderService.runReminderCheck();
    setFlash(
      req,
      'success',
      `Reminder check finished: ${result.stuckCount} stuck file(s), ${result.remindedRequests} reminder batch(es) sent (${result.notificationsCreated} notifications), ${result.skippedRecent} skipped (already reminded within 24 hours).`
    );
    return res.redirect('/admin/dashboard');
  } catch (err) {
    return next(err);
  }
}

function backdateDemo(req, res) {
  try {
    const requestId = parseId(req.body.request_id, 'Please select a valid active request.');
    const request = reminderService.makeRequestLookOld(requestId);
    setFlash(
      req,
      'success',
      `${request.request_no} now looks ${STUCK_DAYS + 1} days old. Click "Run reminder check now" to send the reminder notifications.`
    );
  } catch (err) {
    if (err instanceof HttpError) {
      setFlash(req, 'danger', err.message);
    } else {
      throw err;
    }
  }
  res.redirect('/admin/dashboard');
}

module.exports = {
  dashboard,
  exportCsv,
  requestDetail,
  staffList,
  newStaffForm,
  createStaff,
  editStaffForm,
  updateStaff,
  toggleStaff,
  runReminders,
  backdateDemo,
};
