// Minimal CSV builder with safe escaping.
// Cells starting with = + - @ could be treated as formulas by Excel, so we prefix them with '.

function escapeCsvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function toCsv(headers, rows) {
  const lines = [];
  lines.push(headers.map(escapeCsvCell).join(','));

  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

module.exports = { escapeCsvCell, toCsv };
