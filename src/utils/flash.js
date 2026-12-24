// Flash messages are stored in the session for one redirect, then shown once.

function setFlash(req, type, message) {
  if (!req.session) return;
  req.session.flash = { type, message };
}

function takeFlash(req) {
  if (!req.session || !req.session.flash) return null;
  const flash = req.session.flash;
  delete req.session.flash;
  return flash;
}

module.exports = { setFlash, takeFlash };
