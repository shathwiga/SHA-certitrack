// Print button for the A4 QR slip. Keeps window.print() out of inline HTML (strict CSP).

(function () {
  'use strict';

  var buttons = document.querySelectorAll('[data-print]');
  Array.prototype.forEach.call(buttons, function (button) {
    button.addEventListener('click', function () {
      window.print();
    });
  });
})();
