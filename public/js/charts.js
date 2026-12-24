// Admin dashboard bar chart (Chart.js is served locally from /vendor/chart.js).
// Data comes from data-* attributes on the canvas, so no inline script is needed.

(function () {
  'use strict';

  var canvas = document.getElementById('deskWaitChart');
  if (!canvas || typeof window.Chart === 'undefined') return;

  var labels = [];
  var values = [];
  try {
    labels = JSON.parse(canvas.getAttribute('data-labels') || '[]');
    values = JSON.parse(canvas.getAttribute('data-values') || '[]');
  } catch (error) {
    return;
  }

  new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Average waiting time (hours)',
          data: values,
          backgroundColor: ['rgba(37, 99, 235, 0.78)', 'rgba(13, 148, 136, 0.78)', 'rgba(217, 119, 6, 0.82)'],
          borderColor: ['#2563eb', '#0d9488', '#d97706'],
          borderWidth: 1,
          borderRadius: 8,
          maxBarThickness: 76
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 400 },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: function (context) {
              return ' ' + context.parsed.y + ' hours average';
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Hours' },
          ticks: { precision: 0 }
        },
        x: {
          grid: { display: false }
        }
      }
    }
  });
})();
