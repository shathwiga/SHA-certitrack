// Student pages: My Requests, new request, request tracking, A4 slip and JSON status.

const requestService = require('../services/requestService');
const qrService = require('../services/qrService');
const {
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABELS,
  READY_MESSAGE,
} = require('../config/constants');
const { setFlash } = require('../utils/flash');
const HttpError = require('../utils/httpError');
const { parseId } = require('../utils/validation');

function certificateTypeOptions() {
  return Object.values(CERTIFICATE_TYPES).map((value) => ({
    value,
    label: CERTIFICATE_TYPE_LABELS[value],
  }));
}

function dashboard(req, res) {
  const requests = requestService.listRequestsForStudent(req.user.id);
  res.render('student/dashboard', {
    title: 'My Requests | SHA CertiTrack',
    requests,
  });
}

function newRequestForm(req, res) {
  res.render('student/new-request', {
    title: 'New Certificate Request | SHA CertiTrack',
    certificateTypes: certificateTypeOptions(),
    formError: null,
    values: { certificateType: '', purpose: '' },
  });
}

function createRequest(req, res, next) {
  const values = {
    certificateType: String(req.body.certificate_type || ''),
    purpose: String(req.body.purpose || ''),
  };

  try {
    const request = requestService.createRequest(req.user, {
      certificateType: values.certificateType,
      purpose: values.purpose,
    });
    setFlash(req, 'success', 'Request submitted successfully. Your A4 slip is ready to print.');
    return res.redirect(`/student/requests/${request.id}/slip`);
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) {
      return res.status(400).render('student/new-request', {
        title: 'New Certificate Request | SHA CertiTrack',
        certificateTypes: certificateTypeOptions(),
        formError: err.message,
        values,
      });
    }
    return next(err);
  }
}

async function requestDetail(req, res) {
  const requestId = parseId(req.params.id, 'Request not found.');
  const request = requestService.getRequestForStudent(requestId, req.user.id);
  const history = requestService.listHistory(request.id);
  const statusPayload = requestService.buildStatusPayload(request, history);
  const scanUrl = qrService.buildScanUrl(request.qr_token);
  const qrDataUrl = await qrService.generateQrDataUrl(scanUrl);

  res.render('student/request-detail', {
    title: `${request.request_no} | SHA CertiTrack`,
    request,
    history,
    timeline: statusPayload.timeline,
    statusPayload,
    isTerminal: statusPayload.isTerminal,
    readyMessage: READY_MESSAGE,
    qrDataUrl,
    scanUrl,
    pageScripts: ['/js/tracking.js'],
  });
}

async function requestSlip(req, res) {
  const requestId = parseId(req.params.id, 'Request not found.');
  const request = requestService.getRequestForStudent(requestId, req.user.id);
  const scanUrl = qrService.buildScanUrl(request.qr_token);
  const qrDataUrl = await qrService.generateQrDataUrl(scanUrl);

  res.render('student/request-slip', {
    title: `A4 Slip ${request.request_no} | SHA CertiTrack`,
    request,
    scanUrl,
    qrDataUrl,
    pageScripts: ['/js/print.js'],
  });
}

function requestStatusJson(req, res) {
  const requestId = parseId(req.params.id, 'Request not found.');
  const request = requestService.getRequestForStudent(requestId, req.user.id);
  const history = requestService.listHistory(request.id);
  const payload = requestService.buildStatusPayload(request, history);

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json(payload);
}

module.exports = {
  dashboard,
  newRequestForm,
  createRequest,
  requestDetail,
  requestSlip,
  requestStatusJson,
};
