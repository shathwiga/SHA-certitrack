// In-app notifications: list, mark one as read, mark all as read.

const notificationService = require('../services/notificationService');
const { parseId } = require('../utils/validation');
const { setFlash } = require('../utils/flash');
const HttpError = require('../utils/httpError');

function list(req, res) {
  const notifications = notificationService.listForUser(req.user.id);
  res.render('notifications', {
    title: 'Notifications | SHA CertiTrack',
    notifications,
  });
}

function markRead(req, res) {
  const notificationId = parseId(req.params.id, 'Notification not found.');
  const changed = notificationService.markRead(notificationId, req.user.id);
  if (!changed) {
    throw new HttpError(404, 'Notification not found.');
  }
  setFlash(req, 'success', 'Notification marked as read.');
  res.redirect('/notifications');
}

function readAll(req, res) {
  const changed = notificationService.markAllRead(req.user.id);
  setFlash(
    req,
    'success',
    changed ? `${changed} notification(s) marked as read.` : 'You have no unread notifications.'
  );
  res.redirect('/notifications');
}

module.exports = { list, markRead, readAll };
