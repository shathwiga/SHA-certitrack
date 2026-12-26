// Worker thread for the Turso sync bridge. Runs async @libsql/client queries
// and writes the JSON result into a SharedArrayBuffer for the main thread.

const { parentPort, workerData } = require('node:worker_threads');
const { createClient } = require('@libsql/client');

const { url, authToken, shared } = workerData;
const control = new Int32Array(shared, 0, 2); // [0] = status, [1] = payload length
const payload = new Uint8Array(shared, 8);
const encoder = new TextEncoder();

const client = createClient({ url, authToken });
let activeTransaction = null;

function serializeValue(value) {
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (value instanceof Uint8Array) return Array.from(value);
  return value;
}

function plainRow(row) {
  const result = {};
  for (const key of Object.keys(row)) {
    result[key] = serializeValue(row[key]);
  }
  return result;
}

function reply(response) {
  let bytes = encoder.encode(JSON.stringify(response));
  if (bytes.length > payload.length) {
    bytes = encoder.encode(JSON.stringify({
      ok: false,
      error: { message: 'Turso response was too large for the bridge buffer.' },
    }));
  }
  payload.set(bytes);
  Atomics.store(control, 1, bytes.length);
  Atomics.store(control, 0, 1);
  Atomics.notify(control, 0);
}

// Splits a multi-statement SQL string on semicolons while ignoring comments
// and quoted strings. Needed for schema.sql passed to db.exec().
function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let state = 'normal';
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (state === 'normal') {
      if (ch === '-' && next === '-') {
        current += ch + next;
        state = 'line-comment';
        i += 2;
      } else if (ch === '/' && next === '*') {
        current += ch + next;
        state = 'block-comment';
        i += 2;
      } else if (ch === "'") {
        current += ch;
        state = 'single-quote';
        i += 1;
      } else if (ch === '"') {
        current += ch;
        state = 'double-quote';
        i += 1;
      } else if (ch === '`') {
        current += ch;
        state = 'backtick';
        i += 1;
      } else if (ch === '[') {
        current += ch;
        state = 'bracket';
        i += 1;
      } else if (ch === ';') {
        const statement = current.trim();
        if (statement) statements.push(statement);
        current = '';
        i += 1;
      } else {
        current += ch;
        i += 1;
      }
    } else if (state === 'line-comment') {
      current += ch;
      if (ch === '\n') state = 'normal';
      i += 1;
    } else if (state === 'block-comment') {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        state = 'normal';
        i += 2;
      } else {
        i += 1;
      }
    } else if (state === 'single-quote') {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
      } else if (ch === "'") {
        state = 'normal';
        i += 1;
      } else {
        i += 1;
      }
    } else if (state === 'double-quote') {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 2;
      } else if (ch === '"') {
        state = 'normal';
        i += 1;
      } else {
        i += 1;
      }
    } else if (state === 'backtick') {
      current += ch;
      if (ch === '`') state = 'normal';
      i += 1;
    } else if (state === 'bracket') {
      current += ch;
      if (ch === ']') state = 'normal';
      i += 1;
    }
  }

  const trailing = current.trim();
  if (trailing) statements.push(trailing);
  return statements;
}

function isTransactionControl(sql) {
  return /^(BEGIN|COMMIT|ROLLBACK|END)(\s+(IMMEDIATE|DEFERRED|EXCLUSIVE|TRANSACTION))?$/i.test(sql.trim());
}

async function handleExec(sql) {
  const trimmed = sql.trim();
  const upper = trimmed.toUpperCase();

  if (/^BEGIN(\s+(IMMEDIATE|DEFERRED|EXCLUSIVE))?$/i.test(trimmed)) {
    if (activeTransaction) throw new Error('A transaction is already active.');
    activeTransaction = await client.transaction('write');
    return {};
  }
  if (/^COMMIT(\s+TRANSACTION)?$/i.test(trimmed) || upper === 'END' || upper === 'END TRANSACTION') {
    if (!activeTransaction) return {};
    const tx = activeTransaction;
    activeTransaction = null;
    await tx.commit();
    return {};
  }
  if (/^ROLLBACK(\s+TRANSACTION)?$/i.test(trimmed)) {
    if (!activeTransaction) return {};
    const tx = activeTransaction;
    activeTransaction = null;
    await tx.rollback();
    return {};
  }

  const statements = splitSqlStatements(sql);
  for (const statement of statements) {
    // Turso is a remote database; local-only PRAGMAs are harmless to skip.
    if (/^PRAGMA\s+(journal_mode|foreign_keys|synchronous|busy_timeout|wal_checkpoint)/i.test(statement.trim())) {
      continue;
    }
    if (activeTransaction) {
      await activeTransaction.execute(statement);
    } else {
      await client.execute(statement);
    }
  }
  return {};
}

async function handleQuery(message) {
  const target = activeTransaction || client;
  const result = await target.execute({ sql: message.sql, args: message.args || [] });

  if (message.mode === 'get') {
    return { row: result.rows.length > 0 ? plainRow(result.rows[0]) : null };
  }
  if (message.mode === 'all') {
    return { rows: result.rows.map(plainRow) };
  }
  return {
    run: {
      changes: Number(result.rowsAffected || 0),
      lastInsertRowid: result.lastInsertRowid !== undefined && result.lastInsertRowid !== null
        ? Number(result.lastInsertRowid)
        : undefined,
    },
  };
}

parentPort.on('message', async (message) => {
  try {
    let result;
    if (message.action === 'exec') {
      result = await handleExec(message.sql);
    } else {
      result = await handleQuery(message);
    }
    reply({ ok: true, result });
  } catch (err) {
    reply({
      ok: false,
      error: {
        message: err && err.message ? err.message : 'Turso query failed.',
        code: err && err.code ? String(err.code) : undefined,
      },
    });
  }
});

module.exports = { splitSqlStatements, isTransactionControl };
