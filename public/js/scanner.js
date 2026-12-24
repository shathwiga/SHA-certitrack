// Staff camera scanner (html5-qrcode is served locally from /vendor/html5-qrcode).
// The manual entry form on the same page posts normally without JavaScript.

(function () {
  'use strict';

  var readerEl = document.getElementById('qr-reader');
  if (!readerEl) return;

  var messageEl = document.getElementById('scan-message');
  var scanUrl = readerEl.getAttribute('data-scan-url');
  var csrfToken = readerEl.getAttribute('data-csrf');
  var busy = false;

  function showMessage(text, kind) {
    if (!messageEl) return;
    messageEl.className = 'alert alert-' + (kind || 'info') + ' mt-3 mb-0';
    messageEl.textContent = text;
  }

  function openScannedCode(code) {
    if (busy) return;
    busy = true;
    showMessage('QR detected. Opening the request...', 'info');

    fetch(scanUrl, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-CSRF-Token': csrfToken || ''
      },
      body: JSON.stringify({ code: code })
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return { ok: false, error: 'Unexpected server response. Please use manual entry.' };
          })
          .then(function (data) {
            return { ok: response.ok, data: data };
          });
      })
      .then(function (result) {
        if (result.ok && result.data && result.data.redirect) {
          window.location.assign(result.data.redirect);
          return;
        }
        throw new Error((result.data && result.data.error) || 'Could not open that request.');
      })
      .catch(function (error) {
        busy = false;
        showMessage(error.message || 'Could not open that request.', 'danger');
      });
  }

  if (typeof window.Html5QrcodeScanner === 'undefined') {
    showMessage('Camera scanner library did not load. Please use the manual entry box.', 'warning');
    return;
  }

  try {
    var scanner = new window.Html5QrcodeScanner(
      'qr-reader',
      { fps: 10, qrbox: { width: 240, height: 240 }, rememberLastUsedCamera: true },
      false
    );

    scanner.render(
      function onScanSuccess(decodedText) {
        openScannedCode(decodedText);
      },
      function onScanError() {
        // Fires constantly while the camera is looking for a QR code; ignore.
      }
    );
  } catch (error) {
    showMessage('Could not start the camera scanner. Please use the manual entry box.', 'warning');
  }
})();
