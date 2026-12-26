// Synchronous-looking database wrapper that talks to Turso Cloud from a worker.
//
// The rest of the app was written for node:sqlite's synchronous API
// (db.prepare(...).get/all/run and db.exec). The official Turso client
// (@libsql/client) is async, so this small bridge runs it in a worker thread
// and waits with Atomics. Only one query runs at a time, which is fine for a
// mini project and keeps all existing services unchanged.

const path = require('node:path');
const { Worker } = require('node:worker_threads');

// Static require so Vercel's file tracing includes the libsql client (the
// worker thread requires it at runtime).
require('@libsql/client');

const SHARED_PAYLOAD_BYTES = 8 * 1024 * 1024; // 8 MB is plenty for our pages
const HEADER_BYTES = 8;
const REQUEST_TIMEOUT_MS = 60000;

function createTursoSyncDb({ url, authToken }) {
  const shared = new SharedArrayBuffer(HEADER_BYTES + SHARED_PAYLOAD_BYTES);
  const control = new Int32Array(shared, 0, 2); // [0] = status, [1] = payload length
  const payload = new Uint8Array(shared, HEADER_BYTES, SHARED_PAYLOAD_BYTES);
  const decoder = new TextDecoder();
  let worker = null;
  let closed = false;

  function startWorker() {
    if (worker || closed) return;
    worker = new Worker(path.join(__dirname, 'tursoWorker.js'), {
      workerData: { url, authToken, shared },
    });
    // Do not keep the serverless process alive after a response finishes.
    worker.unref();
    worker.on('error', (err) => {
      console.error('[turso worker error]', err && err.message ? err.message : err);
      worker = null;
    });
    worker.on('exit', () => {
      worker = null;
    });
  }

  function request(message) {
    if (closed) throw new Error('Database connection is closed.');
    startWorker();
    Atomics.store(control, 0, 0);
    Atomics.store(control, 1, 0);
    worker.postMessage(message);

    const waitResult = Atomics.wait(control, 0, 0, REQUEST_TIMEOUT_MS);
    if (waitResult === 'timed-out') {
      try { worker.terminate(); } catch (err) { /* ignore */ }
      worker = null;
      throw new Error('Turso database request timed out.');
    }

    const length = Atomics.load(control, 1);
    const text = decoder.decode(payload.subarray(0, length));
    let response;
    try {
      response = JSON.parse(text);
    } catch (err) {
      throw new Error('Unexpected response from Turso worker.');
    }
    if (!response.ok) {
      const error = new Error((response.error && response.error.message) || 'Turso query failed.');
      if (response.error && response.error.code) error.code = response.error.code;
      throw error;
    }
    return response.result;
  }

  function normalizeArgs(args) {
    return args.map((value) => {
      if (value === undefined) return null;
      if (typeof value === 'bigint') return Number(value);
      return value;
    });
  }

  const db = {
    prepare(sql) {
      return {
        get(...args) {
          const result = request({ action: 'query', mode: 'get', sql, args: normalizeArgs(args) });
          return result.row === null ? undefined : result.row;
        },
        all(...args) {
          const result = request({ action: 'query', mode: 'all', sql, args: normalizeArgs(args) });
          return result.rows;
        },
        run(...args) {
          const result = request({ action: 'query', mode: 'run', sql, args: normalizeArgs(args) });
          return result.run;
        },
      };
    },
    exec(sql) {
      request({ action: 'exec', sql: String(sql) });
      return undefined;
    },
    close() {
      closed = true;
      if (worker) {
        try { worker.terminate(); } catch (err) { /* ignore */ }
        worker = null;
      }
    },
  };

  return db;
}

module.exports = { createTursoSyncDb };
