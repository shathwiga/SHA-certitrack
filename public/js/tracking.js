// Live tracking for the student request page.
// Polls /student/requests/:id/status every 5 seconds and updates the timeline,
// status badge and banners without reloading the page.

(function () {
  'use strict';

  var panel = document.getElementById('trackingPanel');
  if (!panel) return;

  var statusUrl = panel.getAttribute('data-status-url');
  if (!statusUrl) return;

  var badge = document.getElementById('statusBadge');
  var timelineWrap = document.getElementById('timelineWrap');
  var readyBanner = document.getElementById('readyBanner');
  var readyBannerWord = document.getElementById('readyBannerWord');
  var rejectBanner = document.getElementById('rejectBanner');
  var rejectReasonText = document.getElementById('rejectReasonText');
  var rejectTimeText = document.getElementById('rejectTimeText');
  var lastUpdatedText = document.getElementById('lastUpdatedText');

  var STATUS_CLASSES = {
    SUBMITTED: 'text-bg-secondary',
    MENTOR_APPROVED: 'text-bg-info',
    HOD_APPROVED: 'text-bg-primary',
    AD_APPROVED: 'text-bg-warning',
    DEAN_APPROVED: 'text-bg-success',
    COLLECTED: 'text-bg-dark',
    REJECTED: 'text-bg-danger'
  };

  // Nothing can change after Collected or Rejected, so do not poll for terminal requests.
  var stopped = panel.getAttribute('data-initial-terminal') === 'true';
  var inFlight = false;

  function setBadge(status, label) {
    if (!badge) return;
    badge.className = 'badge rounded-pill ct-status-badge ' + (STATUS_CLASSES[status] || 'text-bg-secondary');
    badge.textContent = label || status;
  }

  // Builds the timeline with DOM methods + textContent, so user-entered text
  // (like a rejection reason) can never inject HTML.
  function renderTimeline(items) {
    if (!timelineWrap) return;

    var list = document.createElement('ol');
    list.className = 'ct-timeline list-unstyled mb-0';
    list.id = 'liveTimeline';
    list.setAttribute('aria-label', 'Request progress');

    items.forEach(function (node) {
      var step = document.createElement('li');
      step.className = 'ct-tl-step is-' + node.state;
      step.setAttribute('data-step', node.key);

      var marker = document.createElement('div');
      marker.className = 'ct-tl-marker';
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = node.state === 'done' ? '\u2713' : (node.state === 'rejected' ? '\u2715' : '\u2022');

      var body = document.createElement('div');
      body.className = 'ct-tl-body';

      var title = document.createElement('div');
      title.className = 'ct-tl-title';
      title.textContent = node.label;
      body.appendChild(title);

      if (node.formattedAt) {
        var time = document.createElement('div');
        time.className = 'ct-tl-time';
        time.textContent = node.formattedAt;
        body.appendChild(time);
      }

      var detail = document.createElement('div');
      detail.className = 'ct-tl-detail';
      detail.textContent = node.detail || '';
      body.appendChild(detail);

      step.appendChild(marker);
      step.appendChild(body);
      list.appendChild(step);
    });

    timelineWrap.replaceChildren(list);
  }

  function applyStatus(payload) {
    if (!payload || !payload.status) return;

    setBadge(payload.status, payload.statusLabel);

    if (Array.isArray(payload.timeline)) {
      renderTimeline(payload.timeline);
    }

    if (readyBanner) {
      readyBanner.classList.toggle('d-none', payload.status !== 'DEAN_APPROVED');
    }
    if (readyBannerWord && payload.readyMessage) {
      readyBannerWord.textContent = payload.readyMessage;
    }

    if (rejectBanner) {
      var isRejected = payload.status === 'REJECTED';
      rejectBanner.classList.toggle('d-none', !isRejected);
      if (isRejected) {
        if (rejectReasonText) rejectReasonText.textContent = payload.rejectionReason || '';
        if (rejectTimeText) {
          rejectTimeText.textContent = payload.rejectionAt ? 'Rejected on ' + payload.rejectionAt : '';
        }
      }
    }

    if (lastUpdatedText && payload.lastUpdated) {
      lastUpdatedText.textContent = payload.lastUpdated;
    }
  }

  function poll() {
    if (stopped || inFlight) return;
    inFlight = true;

    fetch(statusUrl, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
      .then(function (response) {
        // Session expired / access lost: stop polling quietly.
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          stopped = true;
          return null;
        }
        var contentType = response.headers.get('content-type') || '';
        if (!response.ok || contentType.indexOf('application/json') === -1) {
          return null;
        }
        return response.json();
      })
      .then(function (payload) {
        if (!payload || !payload.status) return;
        applyStatus(payload);
        if (payload.isTerminal) {
          stopped = true;
        }
      })
      .catch(function () {
        // Network hiccup: keep trying on the next tick.
      })
      .finally(function () {
        inFlight = false;
      });
  }

  if (!stopped) {
    window.setInterval(poll, 5000);
    // When the student switches back to this tab, refresh immediately.
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) poll();
    });
  }
})();
