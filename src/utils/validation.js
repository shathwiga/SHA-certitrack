// Tiny helpers for parsing route parameters safely.

const HttpError = require('./httpError');

// Route ids must be positive whole numbers. Anything else is treated as "not found".
function parseId(value, message = 'Page not found.') {
  const text = String(value ?? '').trim();
  if (!/^\d{1,9}$/.test(text)) {
    throw new HttpError(404, message);
  }
  const id = Number(text);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new HttpError(404, message);
  }
  return id;
}

function isPositiveInt(value) {
  const text = String(value ?? '').trim();
  return /^\d{1,9}$/.test(text) && Number(text) > 0;
}

module.exports = { parseId, isPositiveInt };
