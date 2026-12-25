// Staff pages shared by mentor, HOD, AD (Associate Dean) and Dean.
// Each role is mounted on its own URL prefix (/mentor, /hod, /ad, /dean).

const requestService = require('../services/requestService');
const { ROLE_LABELS } = require('../config/constants');
const { setFlash } = require('../utils/flash');
const HttpError = require('../utils/httpError');
const { parseId } = require('../utils/validation');

function dashboard(req, res) {
  const pending = requestService.getStaffPendingRequests(req.user);
  res.render('staff/dashboard', {
    title: `${ROLE_LABELS[req.user.role]} Dashboard | SHA CertiTrack`,
    pending,
  });
}

function scanPage(req, res) {
  res.render('staff/scan', {
    title: 'Scan QR / Enter Request ID | SHA CertiTrack',
    pageScripts: ['/vendor/html5-qrcode/html5-qrcode.min.js', '/js/scanner.js'],
  });
}

function scanSubmit(req, res, next) {
  const rawCode = req.body && (req.body.code !== undefined ? req.body.code : req.body.request_id);
  const wantsJson =
    Boolean(req.is('application/json')) ||
    String(req.get('Accept') || '').includes('application/json');

  try {
    const request = requestService.scanRequestForStaff(rawCode, req.user);

    if (wantsJson) {
      return res.json({
        ok: true,
        redirect: `${req.baseUrl}/requests/${request.id}`,
      });
    }

    setFlash(
      req,
      'success',
      `File received at ${ROLE_LABELS[req.user.role]} desk. Opened ${request.request_no}.`
    );
    return res.redirect(`${req.baseUrl}/requests/${request.id}`);
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) {
      if (wantsJson) {
        return res.status(err.status).json({ ok: false, error: err.message });
      }
      setFlash(req, 'danger', err.message);
      return res.redirect(`${req.baseUrl}/scan`);
    }
    return next(err);
  }
}

function review(req, res, next) {
  try {
    const requestId = parseId(req.params.id, 'Request not found.');
    const request = requestService.getStaffRequest(requestId, req.user);
    const history = requestService.listHistory(request.id);
    const timeline = requestService.buildTimeline(request, history);
    const actions = requestService.getAllowedActions(request, req.user);

    return res.render('staff/review', {
      title: `${request.request_no} | ${ROLE_LABELS[req.user.role]} | SHA CertiTrack`,
      request,
      history,
      timeline,
      actions,
    });
  } catch (err) {
    return next(err);
  }
}

function approve(req, res) {
  const requestId = parseId(req.params.id, 'Request not found.');
  const request = requestService.act(requestId, req.user, 'APPROVE');
  setFlash(req, 'success', `${request.request_no} approved and moved to the next stage.`);
  res.redirect(`${req.baseUrl}/requests/${request.id}`);
}

function reject(req, res, next) {
  try {
    const requestId = parseId(req.params.id, 'Request not found.');
    const request = requestService.act(requestId, req.user, 'REJECT', {
      reason: req.body.reason,
    });
    setFlash(req, 'success', `${request.request_no} has been rejected.`);
    return res.redirect(`${req.baseUrl}/requests/${request.id}`);
  } catch (err) {
    if (err instanceof HttpError && err.status === 400 && err.message === 'Rejection reason is required.') {
      setFlash(req, 'danger', 'Rejection reason is required.');
      return res.redirect(`${req.baseUrl}/requests/${req.params.id}`);
    }
    return next(err);
  }
}

function collect(req, res) {
  const requestId = parseId(req.params.id, 'Request not found.');
  const request = requestService.act(requestId, req.user, 'COLLECT');
  setFlash(req, 'success', `${request.request_no} marked as Collected.`);
  res.redirect(`${req.baseUrl}/requests/${request.id}`);
}

module.exports = { dashboard, scanPage, scanSubmit, review, approve, reject, collect };
