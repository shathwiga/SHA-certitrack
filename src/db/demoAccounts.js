// Demo departments and accounts. Used by `npm run seed` and the password rotation script.
// These passwords are ONLY for local demos. Run `npm run rotate-demo-passwords` before exposing the app.

const DEMO_DEPARTMENTS = [
  { code: 'CSE', name: 'Computer Science and Engineering' },
  { code: 'ECE', name: 'Electronics and Communication Engineering' },
];

const DEMO_ACCOUNTS = [
  {
    name: 'College Admin',
    email: 'admin@certitrack.test',
    password: 'Admin@12345',
    role: 'admin',
    departmentCode: null,
    rollNo: null,
  },
  {
    name: 'Priya Rajan',
    email: 'clerk@certitrack.test',
    password: 'Clerk@12345',
    role: 'clerk',
    departmentCode: null,
    rollNo: null,
  },
  {
    name: 'Dr. Suresh Kumar',
    email: 'principal@certitrack.test',
    password: 'Principal@12345',
    role: 'principal',
    departmentCode: null,
    rollNo: null,
  },
  {
    name: 'Dr. Anitha Devi',
    email: 'hod.cse@certitrack.test',
    password: 'HodCse@12345',
    role: 'hod',
    departmentCode: 'CSE',
    rollNo: null,
  },
  {
    name: 'Dr. Ramesh Babu',
    email: 'hod.ece@certitrack.test',
    password: 'HodEce@12345',
    role: 'hod',
    departmentCode: 'ECE',
    rollNo: null,
  },
  {
    name: 'Arun Kumar',
    email: 'student1@certitrack.test',
    password: 'Student@12345',
    role: 'student',
    departmentCode: 'CSE',
    rollNo: 'CSE23001',
  },
  {
    name: 'Divya Nandhini',
    email: 'student2@certitrack.test',
    password: 'Student@12345',
    role: 'student',
    departmentCode: 'CSE',
    rollNo: 'CSE23002',
  },
  {
    name: 'Karthik Raja',
    email: 'student3@certitrack.test',
    password: 'Student@12345',
    role: 'student',
    departmentCode: 'ECE',
    rollNo: 'ECE23001',
  },
];

module.exports = { DEMO_DEPARTMENTS, DEMO_ACCOUNTS };
