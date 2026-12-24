// Public camera scanner page (/scan): reads a QR pass and opens /scan/<token>.

(function () {
  'use strict';

  var readerEl = document.getElementById('public-qr-reader');
  if (!readerEl) return;

  var messageEl = document.getElementById('scan-message');
  var scanBase = readerEl.getAttribute('data-scan-base') || '/scan';
  var navigating = false;

  function showMessage(text, kind) {
    if (!messageEl) return;
    messageEl.className = 'alert alert-' + (kind || 'info') + ' mt-3 mb-0';
    messageEl.textContent = text;
  }

  // Accepts a full QR link (http://localhost:3000/scan/<token>), a relative link or a raw token.
  function tokenFromScan(text) {
    var value = String(text || '').trim();
    var marker = '/scan/';
    var pos = value.indexOf(marker);
    if (pos !== -1) {
      value = value.slice(pos + marker.length);
    }
    value = value.split(/[?#]/)[0].replace(/\/+$/, '').trim();
    if (/^[A-Za-z0-9_-]{10,200}$/.test(value)) {
      return value;
    }
    return null;
  }

  if (typeof window.Html5QrcodeScanner === 'undefined') {
    showMessage('Camera scanner library did not load. Please paste the token in the box below.', 'warning');
    return;
  }

  try {
    var scanner = new window.Html5QrcodeScanner(
      'public-qr-reader',
      { fps: 10, qrbox: { width: 240, height: 240 }, rememberLastUsedCamera: true },
      false
    );

    scanner.render(
      function onScanSuccess(decodedText) {
        if (navigating) return;
        var token = tokenFromScan(decodedText);
        if (!token) {
          showMessage('That QR code is not a SHA CertiTrack pass. Scan the QR printed on the certificate slip.', 'warning');
          return;
        }
        navigating = true;
        showMessage('QR detected. Opening verification page...', 'success');
        window.location.assign(scanBase + '/' + encodeURIComponent(token));
      },
      function onScanError() {
        // Ignore per-frame decode misses.
      }
    );
  } catch (error) {
    showMessage('Could not start the camera scanner. Please paste the token in the box below.', 'warning');
  }
})();
