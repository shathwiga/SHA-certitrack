// Small error class that carries an HTTP status code.
// Throw this from services/controllers and the error middleware renders the right page.

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

module.exports = HttpError;
