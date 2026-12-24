// In-app notifications (bell icon + notifications page).

const { db } = require('../db/connection');
const { nowIso } = require('../utils/time');

function createNotification({
  userId,
  requestId = null,
  type,
  title,
  message,
  createdAt = nowIso(),
}) {
  const info = db
    .prepare(
      `INSERT INTO notifications (user_id, request_id, type, title, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(userId, requestId, type, title, message, createdAt);
  return Number(info.lastInsertRowid);
}

function listForUser(userId, limit = 100) {
  return db
    .prepare(
      `SELECT n.*, r.request_no
       FROM notifications n
       LEFT JOIN certificate_requests r ON r.id = n.request_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ?`
    )
    .all(userId, limit);
}

function countUnread(userId) {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(userId);
  return row ? Number(row.count) : 0;
}

function markRead(notificationId, userId) {
  const info = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(notificationId, userId);
  return Number(info.changes);
}

function markAllRead(userId) {
  const info = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
    .run(userId);
  return Number(info.changes);
}

module.exports = {
  createNotification,
  listForUser,
  countUnread,
  markRead,
  markAllRead,
};
