import {scaled,decimal,billAmount} from './money.mjs';
import {postSettlement} from './treasury.mjs';
import { randomUUID } from 'node:crypto';
import { db, transaction } from './db.mjs';
import {attachmentList} from './bill-attachments.mjs';

db.exec(`
CREATE TABLE IF NOT EXISTS customer_accounts (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE(branch_id,name));
CREATE TABLE IF NOT EXISTS customer_entries (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), customer_id TEXT NOT NULL REFERENCES customer_accounts(id), kind TEXT NOT NULL CHECK(kind IN ('BILL','RECEIPT')), reference TEXT NOT NULL, business_date TEXT NOT NULL, product TEXT, quantity TEXT, rate TEXT, amount TEXT NOT NULL, remarks TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, UNIQUE(branch_id,reference));
CREATE TABLE IF NOT EXISTS supplier_accounts (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE(branch_id,name));
CREATE TABLE IF NOT EXISTS supplier_entries (id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), supplier_id TEXT NOT NULL REFERENCES supplier_accounts(id), kind TEXT NOT NULL CHECK(kind IN ('BILL','RECEIPT')), reference TEXT NOT NULL, business_date TEXT NOT NULL, product TEXT, quantity TEXT, rate TEXT, amount TEXT NOT NULL, remarks TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, UNIQUE(branch_id,reference));
`);

export {scaled,decimal,billAmount} from './money.mjs';

export function commercialData(branchId, scope = 'customer') {
  if (!['customer','supplier'].includes(scope)) throw new Error('Invalid account scope');
  return {
    customers: db.prepare(`SELECT * FROM ${scope}_accounts WHERE branch_id = ? ORDER BY name`).all(branchId),
    entries: db.prepare(`SELECT e.*, e.${scope}_id AS customer_id, c.name AS customer_name, c.vehicle FROM ${scope}_entries e JOIN ${scope}_accounts c ON c.id=e.${scope}_id WHERE e.branch_id = ? ORDER BY e.business_date, e.created_at`).all(branchId).map(entry=>({...entry,attachments:attachmentList(branchId,scope,entry.id),treasury_account_id:db.prepare('SELECT account_id FROM commercial_settlements WHERE scope=? AND entry_id=?').get(scope,entry.id)?.account_id||null}))
  };
}

export function commercialPost(branchId, actor, body, audit, fail, scope = 'customer') {
  if (!['customer','supplier'].includes(scope)) fail(400, 'Invalid account scope');
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Expected a request object');
  const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  return (() => {
    if (body.action === 'CUSTOMER') {
      const name = text(body.name); if (name.length < 2) fail(400, 'Customer name is required');
      const id = randomUUID();
      db.prepare(`INSERT INTO ${scope}_accounts VALUES (?, ?, ?, ?, ?, ?)`).run(id, branchId, name, text(body.phone, 40), text(body.vehicle, 40), new Date().toISOString());
      audit(branchId, actor, `${scope}Account`, id, 'CREATED', { name });
    } else {
      if (!['BILL', 'RECEIPT'].includes(body.action)) fail(400, 'Unknown commercial action');
      if (typeof body.customerId !== 'string') fail(400, 'Select an account');
      const customer = db.prepare(`SELECT * FROM ${scope}_accounts WHERE id=? AND branch_id=?`).get(body.customerId, branchId);
      if (!customer) fail(400, 'Select a customer in this branch');
      const reference = text(body.reference, 40); if (!/^[A-Za-z0-9/-]{1,40}$/.test(reference)) fail(400, 'Enter a bill or receipt reference');
      const date = text(body.date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) fail(400, 'Enter a valid business date');
      let amount;
      try { amount = body.action === 'BILL' ? billAmount(body.quantity, body.rate) : decimal(scaled(body.amount, 2)); } catch (error) { fail(400, error.message); }
      if (scaled(amount, 2) <= 0n) fail(400, 'Amount must be greater than zero');
      const product = body.action === 'BILL' ? text(body.product, 80) : null;
      if (body.action === 'BILL' && !product) fail(400, 'Product is required');
      const quantity = body.action === 'BILL' ? decimal(scaled(body.quantity, 3), 3) : null;
      const rate = body.action === 'BILL' ? decimal(scaled(body.rate, 2)) : null;
      const existing = db.prepare(`SELECT *, ${scope}_id AS customer_id FROM ${scope}_entries WHERE branch_id=? AND reference=?`).get(branchId, reference);
      if (existing) {
        const linked=db.prepare('SELECT account_id FROM commercial_settlements WHERE scope=? AND entry_id=?').get(scope,existing.id);
        if((linked?.account_id||null)!==(body.treasuryAccountId||null))fail(409,'Reference already exists with a different cash or bank account');
        if (existing.customer_id !== customer.id || existing.kind !== body.action || existing.amount !== amount || existing.business_date !== date || existing.quantity !== quantity || existing.rate !== rate || existing.product !== product || existing.remarks !== text(body.remarks, 500)) fail(409, 'Reference already exists with different details');
        return commercialData(branchId, scope);
      }
      const id = randomUUID();
      db.prepare(`INSERT INTO ${scope}_entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, branchId, customer.id, body.action, reference, date, product, quantity, rate, amount, text(body.remarks, 500), actor.id, new Date().toISOString());
      if(body.action==='RECEIPT'&&body.treasuryAccountId)postSettlement(branchId,actor,{scope,entryId:id,accountId:body.treasuryAccountId,reference,date,amount,remarks:text(body.remarks,500)},audit,fail);
      audit(branchId, actor, `${scope}Entry`, id, body.action === 'BILL' ? 'BILL_POSTED' : scope === 'supplier' ? 'PAYMENT_POSTED' : 'RECEIPT_POSTED', { reference, amount, accountId: customer.id });
    }
    return commercialData(branchId, scope);
  })();
}

export function commercialWrite(branchId,actor,body,audit,fail,scope='customer'){return transaction(()=>commercialPost(branchId,actor,body,audit,fail,scope));}
