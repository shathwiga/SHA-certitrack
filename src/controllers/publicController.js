// Home page + public QR verification page (/scan/:token).

const requestService = require('../services/requestService');
const { formatIST } = require('../utils/time');

const steps = [
  {
    owner: 'Student',
    title: 'Submit request',
    text: 'Pick a certificate type, add the reason and get a unique QR pass.',
  },
  {
    owner: 'Mentor',
    title: 'Mentor verification',
    text: 'The Mentor checks the details and approves or rejects with a reason.',
  },
  {
    owner: 'HOD',
    title: 'Department approval',
    text: 'The HOD reviews only requests from their own department.',
  },
  {
    owner: 'AD',
    title: 'Associate Dean approval',
    text: 'The Associate Dean (AD) reviews and forwards the request to the Dean.',
  },
  {
    owner: 'Dean',
    title: 'Final approval',
    text: 'The Dean approves and the request status becomes Ready.',
  },
  {
    owner: 'Mentor',
    title: 'Collect certificate',
    text: 'The student shows the QR pass and the Mentor scans it to mark it Collected.',
  },
];

const certificates = [
  {
    code: 'BC',
    title: 'Bonafide Certificate',
    text: 'Confirms that the student is currently studying in this college.',
  },
  {
    code: 'TC',
    title: 'Transfer Certificate (TC)',
    text: 'Issued when a student leaves the college or moves to another institution.',
  },
  {
    code: 'CC',
    title: 'Course Completion',
    text: 'Confirms that the student has successfully completed the course.',
  },
  {
    code: '10+',
    title: '10th, 11th & 12th Certificates',
    text: '10th (SSLC), 11th Standard and 12th (HSC) certificates.',
  },
  {
    code: 'DP',
    title: 'Diploma Certificate',
    text: 'Certificate request for diploma course students.',
  },
  {
    code: 'OT',
    title: 'More Certificates',
    text: 'Conduct, Character, Migration, Provisional, Consolidated Marksheet, Study, Attendance, Medium of Instruction, NOC, Internship and Duplicate certificates.',
  },
];

const roles = [
  {
    code: 'ST',
    title: 'Student',
    text: 'Submits requests, tracks every stage and shows the QR pass at the counter.',
  },
  {
    code: 'MN',
    title: 'Mentor',
    text: 'Verifies new requests and confirms collection using the QR pass.',
  },
  {
    code: 'HD',
    title: 'HOD',
    text: 'Approves or rejects requests from their own department only.',
  },
  {
    code: 'AD',
    title: 'Associate Dean (AD)',
    text: 'Reviews HOD-approved requests and forwards them to the Dean.',
  },
  {
    code: 'DN',
    title: 'Dean',
    text: 'Gives the final approval that makes a certificate Ready.',
  },
  {
    code: 'AM',
    title: 'Admin',
    text: 'Manages staff accounts, views reports and reminders, never approves requests.',
  },
];

function home(req, res) {
  res.render('home', {
    title: 'SHA CertiTrack | QR-based Certificate Tracking',
    steps,
    certificates,
    roles,
  });
}

// Public camera scanner page: /scan (scans a QR pass and opens /scan/<token>).
// A manual token box also works through ?token=... so the page still works without a camera.
function scanPage(req, res) {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';

  if (token) {
    if (/^[A-Za-z0-9_-]{10,200}$/.test(token)) {
      return res.redirect(`/scan/${encodeURIComponent(token)}`);
    }
    return res.status(404).render('public/scan-invalid', {
      title: 'Invalid QR Code | SHA CertiTrack',
      manualError: 'That token does not look like a valid SHA CertiTrack QR token.',
    });
  }

  return res.render('public/scan', {
    title: 'Scan QR Pass | SHA CertiTrack',
    pageScripts: ['/vendor/html5-qrcode/html5-qrcode.min.js', '/js/public-scanner.js'],
  });
}

function scanResult(req, res) {
  res.set('Cache-Control', 'no-store');
  const request = requestService.getPublicRequestByToken(req.params.token);

  if (!request) {
    return res.status(404).render('public/scan-invalid', {
      title: 'Invalid QR Code | SHA CertiTrack',
      manualError: '',
    });
  }

  const history = requestService.listHistory(request.id);
  const timeline = requestService.buildTimeline(request, history);
  const verifiedAt = formatIST(new Date());

  return res.render('public/scan-result', {
    title: `${request.request_no} | SHA CertiTrack Verification`,
    request,
    timeline,
    verifiedAt,
  });
}

module.exports = { home, scanPage, scanResult };
