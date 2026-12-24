// Home page route for now. More public routes (verify, scan) come in later steps.

const express = require('express');
const router = express.Router();

const steps = [
  {
    owner: 'Student',
    title: 'Submit request',
    text: 'Pick a certificate type, add the purpose and get a unique QR pass.',
  },
  {
    owner: 'Clerk',
    title: 'Clerk verification',
    text: 'Clerk checks the details and approves or rejects with a reason.',
  },
  {
    owner: 'HOD',
    title: 'Department approval',
    text: 'The HOD reviews only requests from their own department.',
  },
  {
    owner: 'Principal',
    title: 'Final approval',
    text: 'Principal approves and the request status becomes Ready.',
  },
  {
    owner: 'Clerk',
    title: 'Collect certificate',
    text: 'Student shows the QR pass at the counter and the clerk marks it Collected.',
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
    title: 'Transfer Certificate',
    text: 'Issued when a student leaves the college or moves to another institution.',
  },
  {
    code: 'CC',
    title: 'Course Completion',
    text: 'Confirms that the student has successfully completed the course.',
  },
];

const roles = [
  {
    code: 'ST',
    title: 'Student',
    text: 'Submits requests, tracks every stage and shows the QR pass at the counter.',
  },
  {
    code: 'CL',
    title: 'Clerk',
    text: 'Verifies new requests and confirms collection using the QR pass.',
  },
  {
    code: 'HD',
    title: 'HOD',
    text: 'Approves or rejects requests from their own department only.',
  },
  {
    code: 'PR',
    title: 'Principal',
    text: 'Gives the final approval that makes a certificate Ready.',
  },
  {
    code: 'AD',
    title: 'Admin',
    text: 'Manages users and departments, views all reports and never approves requests.',
  },
];

router.get('/', (req, res) => {
  res.render('home', {
    title: 'CertiTrack | QR-based Certificate Tracking',
    steps,
    certificates,
    roles,
  });
});

module.exports = router;
