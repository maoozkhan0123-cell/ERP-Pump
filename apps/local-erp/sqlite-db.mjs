import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.ERP_DATA_DIR ? resolve(process.env.ERP_DATA_DIR) : join(here, 'data');
mkdirSync(dataDir, { recursive: true });
export const db = new DatabaseSync(join(dataDir, 'local-erp.sqlite'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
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

if (db.prepare('SELECT COUNT(*) AS count FROM branches').get().count === 0) {
  const branches = [
    ['central', 'Central Station', 'CTR', '25', '1'],
    ['north', 'North Station', 'NTH', '25', '1']
  ];
  const insertBranch = db.prepare('INSERT INTO branches VALUES (?, ?, ?, ?, ?)');
  for (const branch of branches) insertBranch.run(...branch);
  const insertTank = db.prepare('INSERT INTO tanks VALUES (?, ?, ?, ?, ?)');
  insertTank.run('central-petrol', 'central', 'T-01', 'Petrol', '20000');
  insertTank.run('central-diesel', 'central', 'T-02', 'Diesel', '20000');
  insertTank.run('north-petrol', 'north', 'T-01', 'Petrol', '20000');
  const insertNozzle = db.prepare('INSERT INTO nozzles VALUES (?, ?, ?, ?)');
  insertNozzle.run('central-n1', 'central', 'central-petrol', 'N-01');
  insertNozzle.run('central-n2', 'central', 'central-diesel', 'N-02');
  insertNozzle.run('north-n1', 'north', 'north-petrol', 'N-01');
  const insertUser = db.prepare('INSERT INTO users VALUES (?, ?, ?)');
  insertUser.run('operator', 'Ayesha · Operator', 'OPERATOR');
  insertUser.run('supervisor', 'Bilal · Supervisor', 'SUPERVISOR');
  insertUser.run('manager', 'Sara · Branch Manager', 'BRANCH_MANAGER');
  insertUser.run('auditor', 'Hassan · Auditor', 'AUDITOR');
  const grant = db.prepare('INSERT INTO user_branches VALUES (?, ?)');
  for (const user of ['operator', 'supervisor', 'manager', 'auditor']) grant.run(user, 'central');
  grant.run('manager', 'north');
  grant.run('auditor', 'north');
}

export function transaction(action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
