import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const { Client, types } = pg;
types.setTypeParser(20, Number);
const databaseUrl = new URL(workerData.url);
databaseUrl.searchParams.delete('sslmode');
const connection = {
  connectionString: databaseUrl.toString(),
  connectionTimeoutMillis: 15000,
  ssl: {
    ca: readFileSync(new URL('../../certs/supabase-ca.crt', import.meta.url), 'utf8'),
    rejectUnauthorized: true
  }
};
let client;
let ready;
let transactionOpen = false;

function connect() {
  if (ready) return ready;
  const current = new Client(connection);
  client = current;
  current.on('error', () => {
    if (client === current) { client = undefined; ready = undefined; transactionOpen = false; }
  });
  ready = (async () => {
    try {
      await current.connect();
      await current.query('CREATE SCHEMA IF NOT EXISTS erp');
      return current;
    } catch (error) {
      if (client === current) { client = undefined; ready = undefined; transactionOpen = false; }
      throw error;
    }
  })();
  return ready;
}

function convert(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`)
    .replace(/\bBLOB\b/gi, 'BYTEA')
    .replace(/\.rowid\b/gi, '.id')
    .replace(/\bBEGIN IMMEDIATE\b/gi, 'BEGIN');
}

function encode(value) {
  if (Buffer.isBuffer(value)) return { __erpBuffer: value.toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
  return value;
}

parentPort.on('message', async ({ sql, params, mode, shared }) => {
  const state = new Int32Array(shared, 0, 2);
  const bytes = new Uint8Array(shared, 8);
  let payload;
  try {
    const active = await connect();
    const values = params.map((value) => value instanceof Uint8Array ? Buffer.from(value) : value);
    const statement = convert(sql);
    const command = statement.trim().replace(/;$/, '').toUpperCase();
    let result;
    if (command === 'BEGIN') {
      result = await active.query('BEGIN');
      transactionOpen = true;
      await active.query('SET LOCAL search_path TO erp');
    } else if (command === 'COMMIT' || command === 'ROLLBACK') {
      result = await active.query(command);
      transactionOpen = false;
    } else if (transactionOpen) {
      result = await active.query(statement, values);
    } else {
      await active.query('BEGIN');
      try {
        await active.query('SET LOCAL search_path TO erp');
        result = await active.query(statement, values);
        await active.query('COMMIT');
      } catch (error) {
        await active.query('ROLLBACK');
        throw error;
      }
    }
    payload = { ok: true, value: mode === 'get' ? encode(result.rows[0]) : mode === 'all' ? encode(result.rows) : { changes: result.rowCount ?? 0 } };
  } catch (error) {
    payload = { ok: false, message: error.message, code: error.code };
  }
  const output = Buffer.from(JSON.stringify(payload));
  if (output.length > bytes.length) {
    const fallback = Buffer.from(JSON.stringify({ ok: false, message: 'Database result is too large' }));
    bytes.set(fallback);
    Atomics.store(state, 1, fallback.length);
  } else {
    bytes.set(output);
    Atomics.store(state, 1, output.length);
  }
  Atomics.store(state, 0, 1);
  Atomics.notify(state, 0);
});
