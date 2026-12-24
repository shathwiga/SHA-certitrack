// Date/time helpers. All timestamps are stored in UTC (ISO 8601) and shown in Indian time.

const IST_TIME_ZONE = 'Asia/Kolkata';

const istDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const istDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const istYearFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
});

function nowIso(date = new Date()) {
  return date.toISOString();
}

function toDate(value) {
  if (value instanceof Date) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Example: "24 Dec 2026, 03:45 pm" in Indian Standard Time.
function formatIST(value) {
  const date = toDate(value);
  if (!date) return '';
  return istDateTimeFormatter.format(date).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
}

function formatISTDate(value) {
  const date = toDate(value);
  if (!date) return '';
  return istDateFormatter.format(date);
}

function getISTYear(date = new Date()) {
  return Number(istYearFormatter.format(date));
}

// Difference in hours between two timestamps (positive when `end` is later).
function diffInHours(start, end = new Date()) {
  const startDate = toDate(start);
  const endDate = toDate(end);
  if (!startDate || !endDate) return 0;
  return (endDate.getTime() - startDate.getTime()) / (60 * 60 * 1000);
}

function diffInDays(start, end = new Date()) {
  return diffInHours(start, end) / 24;
}

module.exports = {
  nowIso,
  formatIST,
  formatISTDate,
  getISTYear,
  diffInHours,
  diffInDays,
};
