import {stationData,stationWrite} from './station.mjs';
import {inventoryData,inventoryWrite} from './inventory.mjs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { commercialData, commercialWrite } from './commercial.mjs';
import {MAX_IMAGE_BYTES, requireBill, saveAttachment, readAttachment} from './bill-attachments.mjs';
import { db, transaction, persistence } from './db.mjs';
import {treasuryData,treasuryWrite,countCash} from './treasury.mjs';
import { authorize } from '../../packages/auth/src/policy.mjs';
import { formatLiters, meterSales, parseLiters, reconcile } from '../../packages/reconciliation/src/index.mjs';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4000);
const tenantId = 'local-demo';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const now = () => new Date().toISOString();

function actorFrom(req) {
  const id = req.headers['x-demo-user'];
  if (typeof id !== 'string') fail(401, 'Select a demo user');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) fail(401, 'Unknown demo user');
  const grants = db.prepare('SELECT branch_id FROM user_branches WHERE user_id = ?').all(id);
  return {
    id: user.id, name: user.name, roleCode: user.role_code, tenantId,
    branchGrants: grants.map((grant) => ({ branchId: grant.branch_id, roleCode: user.role_code, validFrom: '2020-01-01T00:00:00Z', validTo: null }))
  };
}

function check(actor, branchId, action, record = null) {
  const decision = authorize({ actor, tenantId, branchId, action, record: record && { ...record, tenantId, branchId, createdById: record.created_by, risk: record.risk } });
  if (!decision.allowed) fail(403, `Not authorized: ${decision.reason}`);
}

function shiftFor(id, actor, action) {
  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(id);
  if (!shift) fail(404, 'Shift not found');
  check(actor, shift.branch_id, action, { status: shift.status });
  return shift;
}

function audit(branchId, actor, entityType, entityId, action, detail = {}) {
  db.prepare('INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), branchId, actor.id, entityType, entityId, action, JSON.stringify(detail), now());
}

function liters(value, name) {
  try { return formatLiters(parseLiters(value, name)); }
  catch (error) { fail(400, error.message); }
}

function money(value, name) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value)) fail(400, `${name} must be a nonnegative money string`);
  const [whole, fractional = ''] = value.split('.');
  return `${whole}.${fractional.padEnd(2, '0')}`;
}

function sumLiters(values) {
  return formatLiters(values.reduce((total, value) => total + parseLiters(value), 0n));
}

function cashVariance(expected, counted) {
  const cents = (value) => {
    const [whole, fractional] = value.split('.');
    return BigInt(whole) * 100n + BigInt(fractional);
  };
  const diff = cents(counted) - cents(expected);
  const absolute = diff < 0n ? -diff : diff;
  return `${diff < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function branchOverview(branchId, actor) {
  check(actor, branchId, 'operations.read');
  const branch = db.prepare('SELECT * FROM branches WHERE id = ?').get(branchId);
  if (!branch) fail(404, 'Branch not found');
  return {
    branch,
    tanks: db.prepare('SELECT * FROM tanks WHERE branch_id = ? ORDER BY code').all(branchId),
    nozzles: db.prepare('SELECT * FROM nozzles WHERE branch_id = ? ORDER BY code').all(branchId),
    shifts: db.prepare('SELECT * FROM shifts WHERE branch_id = ? ORDER BY opened_at DESC LIMIT 50').all(branchId),
    recentReconciliations: db.prepare(`SELECT r.*, t.code AS tank_code, t.product, s.number AS shift_number
      FROM reconciliations r JOIN tanks t ON t.id = r.tank_id JOIN shifts s ON s.id = r.shift_id
      WHERE s.branch_id = ? AND NOT EXISTS (SELECT 1 FROM reconciliations newer WHERE newer.shift_id=r.shift_id AND newer.tank_id=r.tank_id AND newer.version>r.version) ORDER BY r.created_at DESC LIMIT 200`).all(branchId)
  };
}

function shiftDetail(id, actor) {
  const shift = shiftFor(id, actor, 'operations.read');
  return {
    shift,
    meters: db.prepare(`SELECT m.*, n.code AS nozzle_code, t.code AS tank_code, t.product FROM meter_readings m
      JOIN nozzles n ON n.id = m.nozzle_id JOIN tanks t ON t.id = n.tank_id WHERE m.shift_id = ? ORDER BY n.code`).all(id),
    tanks: db.prepare(`SELECT r.*, t.code AS tank_code, t.product FROM tank_readings r
      JOIN tanks t ON t.id = r.tank_id WHERE r.shift_id = ? ORDER BY t.code, r.kind`).all(id),
    receipts: db.prepare(`SELECT r.*, t.code AS tank_code, t.product FROM receipts r
      JOIN tanks t ON t.id = r.tank_id WHERE r.shift_id = ? ORDER BY r.posted_at`).all(id),
    denominations: JSON.parse(db.prepare('SELECT counts_json FROM shift_denominations WHERE shift_id=?').get(id)?.counts_json || '{}'),
    cash: db.prepare('SELECT * FROM cash_counts WHERE shift_id = ?').get(id) ?? null,
    reconciliations: db.prepare(`SELECT r.*, t.code AS tank_code, t.product FROM reconciliations r
      JOIN tanks t ON t.id = r.tank_id WHERE r.shift_id = ? ORDER BY t.code, r.version DESC`).all(id),
    audit: db.prepare(`SELECT a.*, u.name AS actor_name FROM audit_events a JOIN users u ON u.id = a.actor_id
      WHERE a.branch_id = ? AND a.entity_id = ? ORDER BY a.created_at DESC`).all(shift.branch_id, id)
  };
}

async function jsonBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Content-Type must be application/json');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 32_768) fail(413, 'Request too large');
  }
  try { return JSON.parse(body); } catch { fail(400, 'Invalid JSON'); }
}

function writeShift(actor, branchId, body) {
  check(actor, branchId, 'shift.open');
  if (!db.prepare('SELECT 1 FROM branches WHERE id = ?').get(branchId)) fail(404, 'Branch not found');
  const active = db.prepare("SELECT id FROM shifts WHERE branch_id = ? AND status = 'OPEN'").get(branchId);
  if (active) fail(409, 'Close the active shift before opening another');
  const openingCash = money(body.openingCash ?? '0', 'openingCash');
  const number = typeof body.number === 'string' ? body.number.trim() : '';
  if (!/^[A-Za-z0-9-]{1,30}$/.test(number)) fail(400, 'Shift number must contain letters, numbers, or hyphens');
  return transaction(() => {
    const id = randomUUID();
    db.prepare('INSERT INTO shifts VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, branchId, number, 'OPEN', actor.id, now(), null, openingCash);
    audit(branchId, actor, 'Shift', id, 'OPEN', { number, openingCash });
    return shiftDetail(id, actor);
  });
}

function writeMeter(actor, shift, body) {
  if (shift.status !== 'OPEN') fail(409, 'Only an open shift accepts readings');
  const nozzle = db.prepare('SELECT * FROM nozzles WHERE id = ? AND branch_id = ?').get(body.nozzleId, shift.branch_id);
  if (!nozzle) fail(400, 'Nozzle is not in this branch');
  const opening = liters(body.opening, 'opening');
  const closing = liters(body.closing, 'closing');
  const testsReturned = liters(body.testsReturned ?? '0', 'testsReturned');
  const testsOut = liters(body.testsOut ?? '0', 'testsOut');
  const tests = sumLiters([testsReturned, testsOut]);
  try { meterSales({ opening, closing, approvedTests: tests }); } catch (error) { fail(400, error.message); }
  return transaction(() => {
    db.prepare(`INSERT INTO meter_readings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(shift_id, nozzle_id) DO UPDATE SET opening=excluded.opening, closing=excluded.closing,
      tests_returned=excluded.tests_returned, tests_out=excluded.tests_out, source=excluded.source,
      recorded_by=excluded.recorded_by, recorded_at=excluded.recorded_at`)
      .run(shift.id, nozzle.id, opening, closing, testsReturned, testsOut, 'MANUAL', actor.id, now());
    audit(shift.branch_id, actor, 'Shift', shift.id, 'METER_READING', { nozzleId: nozzle.id, opening, closing, testsReturned, testsOut });
    return shiftDetail(shift.id, actor);
  });
}

function writeTank(actor, shift, body) {
  if (shift.status !== 'OPEN') fail(409, 'Only an open shift accepts readings');
  const tank = db.prepare('SELECT * FROM tanks WHERE id = ? AND branch_id = ?').get(body.tankId, shift.branch_id);
  if (!tank) fail(400, 'Tank is not in this branch');
  if (!['OPENING', 'CLOSING'].includes(body.kind)) fail(400, 'Kind must be OPENING or CLOSING');
  const observed = liters(body.observedLiters, 'observedLiters');
  if (parseLiters(observed) > parseLiters(tank.capacity_liters)) fail(400, 'Reading exceeds tank capacity');
  return transaction(() => {
    db.prepare(`INSERT INTO tank_readings VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(shift_id, tank_id, kind) DO UPDATE SET observed_liters=excluded.observed_liters,
      source=excluded.source, recorded_by=excluded.recorded_by, recorded_at=excluded.recorded_at`)
      .run(shift.id, tank.id, body.kind, observed, 'MANUAL', actor.id, now());
    audit(shift.branch_id, actor, 'Shift', shift.id, 'TANK_READING', { tankId: tank.id, kind: body.kind, observedLiters: observed });
    return shiftDetail(shift.id, actor);
  });
}

function writeReceipt(actor, shift, body) {
  if (shift.status !== 'OPEN') fail(409, 'Only an open shift accepts receipts');
  const tank = db.prepare('SELECT * FROM tanks WHERE id = ? AND branch_id = ?').get(body.tankId, shift.branch_id);
  if (!tank) fail(400, 'Tank is not in this branch');
  const challan = typeof body.challan === 'string' ? body.challan.trim() : '';
  if (!/^[A-Za-z0-9-]{1,40}$/.test(challan)) fail(400, 'Enter a challan reference');
  const observed = liters(body.observedLiters, 'observedLiters');
  if (parseLiters(observed) === 0n) fail(400, 'Receipt liters must be greater than zero');
  const existing = db.prepare('SELECT * FROM receipts WHERE shift_id = ? AND challan = ? AND tank_id = ?').get(shift.id, challan, tank.id);
  if (existing) {
    if (existing.observed_liters !== observed) fail(409, 'Challan already posted with a different quantity');
    return shiftDetail(shift.id, actor);
  }
  return transaction(() => {
    const id = randomUUID();
    db.prepare('INSERT INTO receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, shift.id, tank.id, challan, observed, 'POSTED', actor.id, now());
    audit(shift.branch_id, actor, 'Shift', shift.id, 'RECEIPT_POSTED', { receiptId: id, tankId: tank.id, challan, observedLiters: observed });
    return shiftDetail(shift.id, actor);
  });
}

function writeCash(actor, shift, body) {
  if (shift.status !== 'OPEN') fail(409, 'Only an open shift accepts cash count');
  const expected = money(body.expected, 'expected');
  let counted;
  try { counted = body.denominations ? countCash(body.denominations) : money(body.counted, 'counted'); } catch(error) { fail(400,error.message); }
  const variance = cashVariance(expected, counted);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (variance !== '0.00' && reason.length < 3) fail(400, 'Explain a cash variance');
  return transaction(() => {
    db.prepare(`INSERT INTO cash_counts VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(shift_id) DO UPDATE SET expected=excluded.expected, counted=excluded.counted,
      reason=excluded.reason, recorded_by=excluded.recorded_by, recorded_at=excluded.recorded_at`)
      .run(shift.id, expected, counted, reason || null, actor.id, now());
    audit(shift.branch_id, actor, 'Shift', shift.id, 'CASH_COUNT', { expected, counted, variance, reason });
    if(body.denominations) db.prepare('INSERT INTO shift_denominations VALUES (?,?) ON CONFLICT(shift_id) DO UPDATE SET counts_json=excluded.counts_json').run(shift.id,JSON.stringify(body.denominations));
    else db.prepare('DELETE FROM shift_denominations WHERE shift_id=?').run(shift.id);
    return shiftDetail(shift.id, actor);
  });
}

function closeShift(actor, shift) {
  if (shift.status !== 'OPEN') fail(409, 'Only an open shift can close');
  const nozzles = db.prepare('SELECT id FROM nozzles WHERE branch_id = ?').all(shift.branch_id);
  const tanks = db.prepare('SELECT id FROM tanks WHERE branch_id = ?').all(shift.branch_id);
  for (const nozzle of nozzles) {
    if (!db.prepare('SELECT 1 FROM meter_readings WHERE shift_id = ? AND nozzle_id = ?').get(shift.id, nozzle.id)) fail(409, `Missing meter reading for ${nozzle.id}`);
  }
  for (const tank of tanks) for (const kind of ['OPENING', 'CLOSING']) {
    if (!db.prepare('SELECT 1 FROM tank_readings WHERE shift_id = ? AND tank_id = ? AND kind = ?').get(shift.id, tank.id, kind)) fail(409, `Missing ${kind.toLowerCase()} tank reading for ${tank.id}`);
  }
  if (!db.prepare('SELECT 1 FROM cash_counts WHERE shift_id = ?').get(shift.id)) fail(409, 'Cash count is required');
  return transaction(() => {
    db.prepare("UPDATE shifts SET status = 'CLOSED', closed_at = ? WHERE id = ?").run(now(), shift.id);
    audit(shift.branch_id, actor, 'Shift', shift.id, 'CLOSED');
    return shiftDetail(shift.id, actor);
  });
}

function calculateShift(actor, shift) {
  if (shift.status !== 'CLOSED') fail(409, 'Close the shift before reconciliation');
  const branch = db.prepare('SELECT * FROM branches WHERE id = ?').get(shift.branch_id);
  const tanks = db.prepare('SELECT * FROM tanks WHERE branch_id = ?').all(shift.branch_id);
  return transaction(() => {
    for (const tank of tanks) {
      const readings = db.prepare('SELECT kind, observed_liters FROM tank_readings WHERE shift_id = ? AND tank_id = ?').all(shift.id, tank.id);
      const opening = readings.find((item) => item.kind === 'OPENING')?.observed_liters;
      const physicalClosing = readings.find((item) => item.kind === 'CLOSING')?.observed_liters;
      const receipts = db.prepare("SELECT observed_liters FROM receipts WHERE shift_id = ? AND tank_id = ? AND status = 'POSTED'").all(shift.id, tank.id);
      const meters = db.prepare(`SELECT m.* FROM meter_readings m JOIN nozzles n ON n.id = m.nozzle_id
        WHERE m.shift_id = ? AND n.tank_id = ?`).all(shift.id, tank.id);
      const netSales = meters.map((meter) => meterSales({ opening: meter.opening, closing: meter.closing,
        approvedTests: sumLiters([meter.tests_returned, meter.tests_out]) }).netSaleLiters);
      const input = {
        opening, verifiedReceipts: sumLiters(receipts.map((item) => item.observed_liters)),
        netDispenserSales: sumLiters(netSales), approvedTestsOut: sumLiters(meters.map((meter) => meter.tests_out)),
        physicalClosing, warningLiters: branch.warning_liters, warningPercent: branch.warning_percent
      };
      const result = reconcile(input);
      const id = randomUUID();
      const version = (db.prepare('SELECT MAX(version) AS version FROM reconciliations WHERE shift_id = ? AND tank_id = ?').get(shift.id, tank.id).version ?? 0) + 1;
      db.prepare('INSERT INTO reconciliations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, shift.id, tank.id, version, result.needsReview ? 'NEEDS_REVIEW' : 'CALCULATED',
          JSON.stringify(input), JSON.stringify(result), actor.id, now(), null, null);
      audit(shift.branch_id, actor, 'Shift', shift.id, 'RECONCILED', { reconciliationId: id, tankId: tank.id, version, varianceLiters: result.varianceLiters });
    }
    return shiftDetail(shift.id, actor);
  });
}

function approveReconciliation(actor, id) {
  const item = db.prepare(`SELECT r.*, s.branch_id FROM reconciliations r JOIN shifts s ON s.id = r.shift_id WHERE r.id = ?`).get(id);
  if (!item) fail(404, 'Reconciliation not found');
  if (!['NEEDS_REVIEW', 'CALCULATED'].includes(item.status)) fail(409, 'Reconciliation is not awaiting approval');
  check(actor, item.branch_id, 'reconciliation.approve', { status: item.status, created_by: item.created_by, risk: item.status === 'NEEDS_REVIEW' ? 'MATERIAL' : 'NORMAL' });
  if (item.status === 'NEEDS_REVIEW' && !db.prepare('SELECT 1 FROM audit_events WHERE entity_type = ? AND entity_id = ? AND action = ?').get('Reconciliation', id, 'INVESTIGATED')) {
    fail(409, 'Material variance requires an investigation before approval');
  }
  return transaction(() => {
    db.prepare("UPDATE reconciliations SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?").run(actor.id, now(), id);
    audit(item.branch_id, actor, 'Reconciliation', id, 'APPROVED');
    return shiftDetail(item.shift_id, actor);
  });
}

function investigate(actor, id, body) {
  const item = db.prepare(`SELECT r.*, s.branch_id FROM reconciliations r JOIN shifts s ON s.id = r.shift_id WHERE r.id = ?`).get(id);
  if (!item) fail(404, 'Reconciliation not found');
  check(actor, item.branch_id, 'reconciliation.investigate');
  if (item.status !== 'NEEDS_REVIEW') fail(409, 'Only a material variance needs investigation');
  const cause = typeof body.cause === 'string' ? body.cause.trim() : '';
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  if (cause.length < 5 || action.length < 5) fail(400, 'Enter a cause and corrective action');
  return transaction(() => {
    audit(item.branch_id, actor, 'Reconciliation', id, 'INVESTIGATED', { cause, correctiveAction: action });
    return shiftDetail(item.shift_id, actor);
  });
}

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'"
  });
  res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}

export async function handleRequest(req, res) {
  try {
    const path = new URL(req.url, `http://${host}:${port}`).pathname;
    if (req.method === 'GET' && path === '/health') {
      send(res, 200, { status: 'ok', mode: 'local-development-api', persistence }); return;
    }
    const actor = actorFrom(req);
    const stationMatch=path.match(/^\/api\/branches\/([^/]+)\/station$/);
    if(stationMatch){
      check(actor,stationMatch[1],req.method==='GET'?'operations.read':'station.write');
      if(req.method==='GET'){send(res,200,stationData(stationMatch[1]));return;}
      if(req.method==='POST'){send(res,200,stationWrite(stationMatch[1],actor,await jsonBody(req),audit,fail));return;}
    }
    const inventoryMatch=path.match(/^\/api\/branches\/([^/]+)\/inventory$/);
    if(inventoryMatch){
      check(actor,inventoryMatch[1],req.method==='GET'?'operations.read':'inventory.write');
      if(req.method==='GET'){send(res,200,inventoryData(inventoryMatch[1]));return;}
      if(req.method==='POST'){send(res,200,inventoryWrite(inventoryMatch[1],actor,await jsonBody(req),audit,fail));return;}
    }
    const treasuryMatch=path.match(/^\/api\/branches\/([^/]+)\/treasury$/);
    if(treasuryMatch){
      check(actor,treasuryMatch[1],req.method==='GET'?'operations.read':'treasury.write');
      if(req.method==='GET'){send(res,200,treasuryData(treasuryMatch[1]));return;}
      if(req.method==='POST'){send(res,200,treasuryWrite(treasuryMatch[1],actor,await jsonBody(req),audit,fail));return;}
    }
    const imageMatch=path.match(/^\/api\/branches\/([^/]+)\/(commercial|payables)\/([^/]+)\/attachments(?:\/([^/]+))?$/);
    if(imageMatch){
      const [,branch,register,entryId,imageId]=imageMatch;
      const scope=register==='payables'?'supplier':'customer';
      check(actor,branch,req.method==='GET'?'operations.read':scope==='supplier'?'receipt.post':'sale.write');
      requireBill(branch,scope,entryId,fail);
      if(req.method==='POST'&&!imageId){
        if(Number(req.headers['content-length']||0)>MAX_IMAGE_BYTES) fail(413,'Image exceeds 5 MB');
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>MAX_IMAGE_BYTES) fail(413,'Image exceeds 5 MB');chunks.push(chunk);}
        let filename;try{filename=decodeURIComponent(String(req.headers['x-file-name']||'bill-image'));}catch{fail(400,'Invalid filename');}
        const images=saveAttachment(branch,scope,entryId,actor,filename,String(req.headers['content-type']||'').split(';')[0],Buffer.concat(chunks),audit,fail);
        send(res,200,{attachments:images});return;
      }
      if(req.method==='GET'&&imageId){
        const record=readAttachment(branch,scope,entryId,imageId,fail);
        audit(branch,actor,'BillAttachment',imageId,'IMAGE_VIEWED',{entryId,scope});
        send(res,200,Buffer.from(record.content),record.media_type);return;
      }
      fail(405,'Unsupported attachment action');
    }
    const commercialMatch = path.match(/^\/api\/branches\/([^/]+)\/(commercial|payables)$/);
    if (commercialMatch) {
      const scope = commercialMatch[2] === 'payables' ? 'supplier' : 'customer';
      check(actor, commercialMatch[1], req.method === 'GET' ? 'operations.read' : scope === 'supplier' ? 'receipt.post' : 'sale.write');
      if (req.method === 'GET') { send(res, 200, commercialData(commercialMatch[1], scope)); return; }
      if (req.method === 'POST') { send(res, 200, commercialWrite(commercialMatch[1], actor, await jsonBody(req), audit, fail, scope)); return; }
    }
    if (req.method === 'GET' && path === '/api/bootstrap') {
      const users = db.prepare('SELECT id, name, role_code FROM users ORDER BY name').all();
      const branches = db.prepare(`SELECT b.* FROM branches b JOIN user_branches ub ON ub.branch_id = b.id
        WHERE ub.user_id = ? ORDER BY b.name`).all(actor.id);
      send(res, 200, { actor: { id: actor.id, name: actor.name, roleCode: actor.roleCode }, users, branches }); return;
    }
    let match = path.match(/^\/api\/branches\/([^/]+)\/overview$/);
    if (req.method === 'GET' && match) { send(res, 200, branchOverview(match[1], actor)); return; }
    if (req.method === 'POST' && path === '/api/shifts') {
      const body = await jsonBody(req); send(res, 201, writeShift(actor, body.branchId, body)); return;
    }
    match = path.match(/^\/api\/shifts\/([^/]+)(?:\/(meters|tanks|receipts|cash|close|reconcile))?$/);
    if (match) {
      const action = { meters: 'reading.write', tanks: 'reading.write', receipts: 'receipt.post', cash: 'cash.count', close: 'shift.close', reconcile: 'reconciliation.calculate' }[match[2]];
      const shift = shiftFor(match[1], actor, action ?? 'operations.read');
      if (req.method === 'GET' && !match[2]) { send(res, 200, shiftDetail(shift.id, actor)); return; }
      if (req.method === 'POST') {
        const body = ['close', 'reconcile'].includes(match[2]) ? null : await jsonBody(req);
        const handler = { meters: writeMeter, tanks: writeTank, receipts: writeReceipt, cash: writeCash, close: closeShift, reconcile: calculateShift }[match[2]];
        if (handler) { send(res, 200, handler(actor, shift, body)); return; }
      }
    }
    match = path.match(/^\/api\/reconciliations\/([^/]+)\/(investigate|approve)$/);
    if (req.method === 'POST' && match) {
      send(res, 200, match[2] === 'investigate' ? investigate(actor, match[1], await jsonBody(req)) : approveReconciliation(actor, match[1])); return;
    }
    fail(404, 'Not found');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : error.errcode === 2067 || error.code === '23505' ? 409 : 500;
    if (status === 500) console.error(error);
    send(res, status, { error: status === 500 ? 'Internal server error' : error.message });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer(handleRequest).listen(port, host, () => console.log(`Petroleum ERP local development API: http://${host}:${port}`));
}
