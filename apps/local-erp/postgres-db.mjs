import { Worker } from 'node:worker_threads';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const shared = new SharedArrayBuffer(32 * 1024 * 1024);
const state = new Int32Array(shared, 0, 2);
const bytes = new Uint8Array(shared, 8);
const workerPath = [
  process.env.ERP_WORKER_PATH,
  resolve(process.cwd(), 'apps/local-erp/postgres-worker.mjs'),
  resolve(process.cwd(), '../local-erp/postgres-worker.mjs')
].find((path) => path && existsSync(path));
if (!workerPath) throw new Error('PostgreSQL worker file is missing');
const worker = new Worker(workerPath, {
  workerData: { url: process.env.ERP_DATABASE_URL }
});
worker.unref();

function decode(key, value) {
  return value && typeof value === 'object' && value.__erpBuffer
    ? Buffer.from(value.__erpBuffer, 'base64')
    : value;
}

function query(sql, params = [], mode = 'run') {
  Atomics.store(state, 0, 0);
  worker.postMessage({ sql, params, mode, shared });
  if (Atomics.wait(state, 0, 0, 30000) === 'timed-out') {
    throw new Error('PostgreSQL request timed out');
  }
  const length = Atomics.load(state, 1);
  const payload = JSON.parse(Buffer.from(bytes.subarray(0, length)).toString(), decode);
  if (!payload.ok) {
    const error = new Error(payload.message);
    error.code = payload.code;
    throw error;
  }
  return payload.value;
}

export const db = {
  exec(sql) { query(sql); },
  prepare(sql) {
    return {
      get(...params) { return query(sql, params, 'get'); },
      all(...params) { return query(sql, params, 'all'); },
      run(...params) { return query(sql, params, 'run'); }
    };
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS branches (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, warning_liters TEXT NOT NULL, warning_percent TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tanks (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), code TEXT NOT NULL, product TEXT NOT NULL, capacity_liters TEXT NOT NULL, UNIQUE(branch_id, code));
CREATE TABLE IF NOT EXISTS nozzles (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), tank_id TEXT NOT NULL REFERENCES tanks(id), code TEXT NOT NULL, UNIQUE(branch_id, code));
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role_code TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_branches (user_id TEXT NOT NULL REFERENCES users(id), branch_id TEXT NOT NULL REFERENCES branches(id), PRIMARY KEY(user_id, branch_id));
CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), number TEXT NOT NULL, status TEXT NOT NULL, opened_by TEXT NOT NULL REFERENCES users(id), opened_at TEXT NOT NULL, closed_at TEXT, opening_cash TEXT NOT NULL, UNIQUE(branch_id, number));
CREATE TABLE IF NOT EXISTS meter_readings (shift_id TEXT NOT NULL REFERENCES shifts(id), nozzle_id TEXT NOT NULL REFERENCES nozzles(id), opening TEXT NOT NULL, closing TEXT NOT NULL, tests_returned TEXT NOT NULL, tests_out TEXT NOT NULL, source TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES users(id), recorded_at TEXT NOT NULL, PRIMARY KEY(shift_id, nozzle_id));
CREATE TABLE IF NOT EXISTS tank_readings (shift_id TEXT NOT NULL REFERENCES shifts(id), tank_id TEXT NOT NULL REFERENCES tanks(id), kind TEXT NOT NULL CHECK(kind IN ('OPENING','CLOSING')), observed_liters TEXT NOT NULL, source TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES users(id), recorded_at TEXT NOT NULL, PRIMARY KEY(shift_id, tank_id, kind));
CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, shift_id TEXT NOT NULL REFERENCES shifts(id), tank_id TEXT NOT NULL REFERENCES tanks(id), challan TEXT NOT NULL, observed_liters TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'POSTED', posted_by TEXT NOT NULL REFERENCES users(id), posted_at TEXT NOT NULL, UNIQUE(shift_id, challan, tank_id));
CREATE TABLE IF NOT EXISTS cash_counts (shift_id TEXT PRIMARY KEY REFERENCES shifts(id), expected TEXT NOT NULL, counted TEXT NOT NULL, reason TEXT, recorded_by TEXT NOT NULL REFERENCES users(id), recorded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reconciliations (id TEXT PRIMARY KEY, shift_id TEXT NOT NULL REFERENCES shifts(id), tank_id TEXT NOT NULL REFERENCES tanks(id), version INTEGER NOT NULL, status TEXT NOT NULL, input_json TEXT NOT NULL, result_json TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, approved_by TEXT REFERENCES users(id), approved_at TEXT, UNIQUE(shift_id, tank_id, version));
CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), actor_id TEXT NOT NULL REFERENCES users(id), entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS shifts_branch_status ON shifts(branch_id, status);
CREATE INDEX IF NOT EXISTS receipts_shift_tank ON receipts(shift_id, tank_id);
CREATE INDEX IF NOT EXISTS audit_events_branch_time ON audit_events(branch_id, created_at);
`);

if (!process.env.ERP_SKIP_BOOTSTRAP && db.prepare('SELECT COUNT(*) AS count FROM branches').get().count === 0) {
  for (const branch of [['central', 'Central Station', 'CTR', '25', '1'], ['north', 'North Station', 'NTH', '25', '1']]) db.prepare('INSERT INTO branches VALUES (?, ?, ?, ?, ?)').run(...branch);
  for (const tank of [['central-petrol', 'central', 'T-01', 'Petrol', '20000'], ['central-diesel', 'central', 'T-02', 'Diesel', '20000'], ['north-petrol', 'north', 'T-01', 'Petrol', '20000']]) db.prepare('INSERT INTO tanks VALUES (?, ?, ?, ?, ?)').run(...tank);
  for (const nozzle of [['central-n1', 'central', 'central-petrol', 'N-01'], ['central-n2', 'central', 'central-diesel', 'N-02'], ['north-n1', 'north', 'north-petrol', 'N-01']]) db.prepare('INSERT INTO nozzles VALUES (?, ?, ?, ?)').run(...nozzle);
  for (const user of [['operator', 'Ayesha · Operator', 'OPERATOR'], ['supervisor', 'Bilal · Supervisor', 'SUPERVISOR'], ['manager', 'Sara · Branch Manager', 'BRANCH_MANAGER'], ['auditor', 'Hassan · Auditor', 'AUDITOR']]) db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(...user);
  for (const user of ['operator', 'supervisor', 'manager', 'auditor']) db.prepare('INSERT INTO user_branches VALUES (?, ?)').run(user, 'central');
  for (const user of ['manager', 'auditor']) db.prepare('INSERT INTO user_branches VALUES (?, ?)').run(user, 'north');
}

export function transaction(action) {
  db.exec('BEGIN');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
