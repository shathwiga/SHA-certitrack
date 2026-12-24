// Values every EJS view can use: current user, role home, unread bell count, flash message.

const { ROLE_HOME } = require('../config/constants');
const { takeFlash } = require('../utils/flash');
const { formatIST } = require('../utils/time');
const notificationService = require('../services/notificationService');

function viewLocals(req, res, next) {
  const user = req.user || null;

  res.locals.currentUser = user;
  res.locals.currentPath = req.path || '';
  res.locals.roleHome = ROLE_HOME;
  res.locals.roleBase = user ? ROLE_HOME[user.role].replace(/\/dashboard$/, '') : '';
  res.locals.unreadCount = user ? notificationService.countUnread(user.id) : 0;
  res.locals.flash = takeFlash(req);
  res.locals.formatIST = formatIST;

  next();
}

module.exports = { viewLocals };
