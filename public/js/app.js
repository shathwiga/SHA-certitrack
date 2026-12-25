// Small shared UI helpers. No inline scripts are used, so this file works with a strict CSP.

(function () {
  'use strict';

  // Ask before submitting forms that have a data-confirm message (approve, reject, collect, disable...).
  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || typeof form.getAttribute !== 'function') return;
    var message = form.getAttribute('data-confirm');
    if (message && !window.confirm(message)) {
      event.preventDefault();
    }
  });

  // Staff form: the department dropdown is needed for the Mentor and HOD roles.
  var staffForm = document.getElementById('staffForm');
  if (staffForm) {
    var roleSelect = staffForm.querySelector('[data-role-select]');
    var deptField = staffForm.querySelector('[data-dept-field]');
    var deptSelect = deptField ? deptField.querySelector('select') : null;

    var syncDepartmentField = function () {
      if (!roleSelect || !deptField || !deptSelect) return;
      var needsDepartment = roleSelect.value === 'hod' || roleSelect.value === 'mentor';
      deptField.classList.toggle('d-none', !needsDepartment);
      deptSelect.disabled = !needsDepartment;
      deptSelect.required = needsDepartment;
    };

    if (roleSelect) {
      roleSelect.addEventListener('change', syncDepartmentField);
      syncDepartmentField();
    }
  }
})();
