// QR code helpers. The QR content is PUBLIC_URL + "/scan/" + token.

const QRCode = require('qrcode');
const { PUBLIC_URL } = require('../config/config');

function buildScanUrl(token) {
  return `${PUBLIC_URL}/scan/${encodeURIComponent(token)}`;
}

async function generateQrDataUrl(text) {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 320,
    color: {
      dark: '#101d4a',
      light: '#ffffff',
    },
  });
}

module.exports = { buildScanUrl, generateQrDataUrl };
