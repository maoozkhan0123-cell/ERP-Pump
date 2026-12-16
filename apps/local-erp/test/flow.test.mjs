import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

let base;
let serverProcess;
let dataDir;
const root = fileURLToPath(new URL('../../../', import.meta.url));

before(async () => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  probe.close();
  dataDir = mkdtempSync(join(tmpdir(), 'petrol-erp-e2e-'));
  const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: root, env: { ...process.env, PORT: String(port), ERP_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe']
  });
  base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch { /* server still starting */ }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('Local ERP test server did not start');
});

after(async () => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
    await once(serverProcess, 'exit');
  }
  if (dataDir && dirname(resolve(dataDir)) === resolve(tmpdir()) && basename(dataDir).startsWith('petrol-erp-e2e-')) {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

async function request(path, user = 'supervisor', body) {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-demo-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

test('complete local shift flow persists stock, cash, review, and branch policy', async () => {
  const number = `E2E-${Date.now()}`;
  const created = await request('/api/shifts', 'supervisor', { branchId: 'central', number, openingCash: '5000' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const shiftId = created.body.shift.id;
  assert.equal(created.body.shift.status, 'OPEN');

  const operatorCrossBranch = await request(`/api/branches/north/overview`, 'operator');
  assert.equal(operatorCrossBranch.status, 403);

  for (const [nozzleId, opening, closing, testsOut] of [
    ['central-n1', '1000', '4000', '20'], ['central-n2', '2000', '2500', '0']
  ]) {
    const saved = await request(`/api/shifts/${shiftId}/meters`, 'operator', { nozzleId, opening, closing, testsReturned: '0', testsOut });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  }
  for (const [tankId, opening, closing] of [
    ['central-petrol', '10000', '10970'], ['central-diesel', '10000', '9500']
  ]) {
    for (const [kind, observedLiters] of [['OPENING', opening], ['CLOSING', closing]]) {
      const saved = await request(`/api/shifts/${shiftId}/tanks`, 'operator', { tankId, kind, observedLiters });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
    }
  }
  const receipt = await request(`/api/shifts/${shiftId}/receipts`, 'supervisor', {
    tankId: 'central-petrol', challan: number, observedLiters: '4000'
  });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
  const duplicate = await request(`/api/shifts/${shiftId}/receipts`, 'supervisor', {
    tankId: 'central-petrol', challan: number, observedLiters: '4000'
  });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.receipts.length, 1);

  const cash = await request(`/api/shifts/${shiftId}/cash`, 'supervisor', { expected: '5000', counted: '5000' });
  assert.equal(cash.status, 200, JSON.stringify(cash.body));
  const closed = await request(`/api/shifts/${shiftId}/close`, 'supervisor', {});
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.shift.status, 'CLOSED');
  const lockedEdit = await request(`/api/shifts/${shiftId}/meters`, 'operator', {
    nozzleId: 'central-n1', opening: '1000', closing: '4001'
  });
  assert.equal(lockedEdit.status, 409);

  const calculated = await request(`/api/shifts/${shiftId}/reconcile`, 'supervisor', {});
  assert.equal(calculated.status, 200, JSON.stringify(calculated.body));
  const petrol = calculated.body.reconciliations.find((item) => item.tank_id === 'central-petrol');
  assert.ok(petrol);
  assert.equal(JSON.parse(petrol.result_json).varianceLiters, '-30.000');
  assert.equal(petrol.status, 'NEEDS_REVIEW');
  const earlyApproval = await request(`/api/reconciliations/${petrol.id}/approve`, 'manager', {});
  assert.equal(earlyApproval.status, 409);
  const investigation = await request(`/api/reconciliations/${petrol.id}/investigate`, 'supervisor', {
    cause: 'Tank dip requires checking', action: 'Repeat dip and review calibration'
  });
  assert.equal(investigation.status, 200, JSON.stringify(investigation.body));
  const approved = await request(`/api/reconciliations/${petrol.id}/approve`, 'manager', {});
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.reconciliations.find((item) => item.id === petrol.id).status, 'APPROVED');
  assert.ok(approved.body.audit.length >= 1);

  const persisted = await request(`/api/shifts/${shiftId}`, 'auditor');
  assert.equal(persisted.status, 200, JSON.stringify(persisted.body));
  assert.equal(persisted.body.receipts.length, 1);
  assert.equal(persisted.body.reconciliations.find((item) => item.id === petrol.id).status, 'APPROVED');
});

test('customer receivables and supplier payables stay separate with exact billing and retry protection', async () => {
  for (const endpoint of ['commercial','payables']) {
    const path = `/api/branches/central/${endpoint}`;
    let result = await request(path, 'supervisor', {action:'CUSTOMER',name:`Test ${endpoint}`,phone:'',vehicle:''});
    assert.equal(result.status,200,JSON.stringify(result.body));
    const id=result.body.customers[0].id;
    const payload={action:'BILL',customerId:id,reference:'B-001',date:'2026-12-11',product:'Petrol',quantity:'1.125',rate:'300.10'};
    result=await request(path,'supervisor',payload);
    assert.equal(result.status,200,JSON.stringify(result.body));
    assert.equal(result.body.entries[0].amount,'337.61');
    result=await request(path,'supervisor',payload);
    assert.equal(result.body.entries.length,1);
    const conflict=await request(path,'supervisor',{...payload,rate:'300.11'});
    assert.equal(conflict.status,409);
    result=await request(path,'supervisor',{action:'RECEIPT',customerId:id,reference:'R-001',date:'2026-12-11',amount:'37.61'});
    assert.equal(result.status,200);
    assert.equal(result.body.entries.length,2);
    const denied=await request(path,'auditor',payload);
    assert.equal(denied.status,403);
    const cross=await request(`/api/branches/north/${endpoint}`,'operator');
    assert.equal(cross.status,403);
  }
  const c=await request('/api/branches/central/commercial');
  const s=await request('/api/branches/central/payables');
  assert.notEqual(c.body.customers[0].id,s.body.customers[0].id);
});

test('bill images are stored, deduplicated, and protected by branch and posting permissions', async () => {
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1S0AAAAASUVORK5CYII=','base64');
 for(const register of ['commercial','payables']){
  const path=`/api/branches/central/${register}`;
  const account=await request(path,'supervisor',{action:'CUSTOMER',name:`Attachment ${register}`});
  const id=account.body.customers.find(c=>c.name===`Attachment ${register}`).id;
  const posted=await request(path,'supervisor',{action:'BILL',customerId:id,reference:`IMG-${register}`,date:'2026-12-11',product:'Petrol',quantity:'1',rate:'100'});
  const bill=posted.body.entries.find(e=>e.reference===`IMG-${register}`);
  const url=`${base}${path}/${bill.id}/attachments`;
  const upload=(user,bytes=png,type='image/png')=>fetch(url,{method:'POST',headers:{'x-demo-user':user,'content-type':type,'x-file-name':encodeURIComponent('Bill photo.png')},body:bytes});
  assert.equal((await upload('auditor')).status,403);
  assert.equal((await upload('supervisor',Buffer.from('<svg/>'),'image/png')).status,415);
  const first=await upload('supervisor');assert.equal(first.status,200);const images=(await first.json()).attachments;assert.equal(images.length,1);
  const duplicate=await upload('supervisor');assert.equal((await duplicate.json()).attachments.length,1);
  const imageUrl=`${url}/${images[0].id}`;
  const read=await fetch(imageUrl,{headers:{'x-demo-user':'auditor'}});assert.equal(read.status,200);assert.equal(read.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await read.arrayBuffer()),png);
  const wrongBranch=await fetch(imageUrl.replace('/central/','/north/'),{headers:{'x-demo-user':'manager'}});assert.equal(wrongBranch.status,404);
  const anonymous=await fetch(imageUrl);assert.equal(anonymous.status,401);
  const saved=await request(path);assert.equal(saved.body.entries.find(e=>e.id===bill.id).attachments.length,1);
 }
});

test('treasury transfers conserve funds, retries are safe, reversals are linked, and settlement is atomic',async()=>{
 const path='/api/branches/central/treasury';
 assert.equal((await request(path,'supervisor',{action:'ACCOUNT',name:'Till',kind:'CASH',opening:'1000'})).status,403);
 let result=await request(path,'manager',{action:'ACCOUNT',name:'Till',kind:'CASH',opening:'1000'});
 assert.equal(result.status,200,JSON.stringify(result.body));const till=result.body.accounts.find(a=>a.name==='Till').id;
 result=await request(path,'manager',{action:'ACCOUNT',name:'Bank',kind:'BANK',opening:'0'});const bank=result.body.accounts.find(a=>a.name==='Bank').id;
 const transfer={action:'TRANSFER',reference:'DEP-001',date:'2026-12-11',sourceId:till,destinationId:bank,amount:'250.10'};
 result=await request(path,'supervisor',transfer);assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.accounts.find(a=>a.id===till).balance,'749.90');assert.equal(result.body.accounts.find(a=>a.id===bank).balance,'250.10');
 const count=result.body.events.length;
 assert.equal((await request(path,'supervisor',transfer)).body.events.length,count);
 assert.equal((await request(path,'supervisor',{...transfer,amount:'1'})).status,409);
 assert.equal((await request(path,'supervisor',{...transfer,reference:'OVERDRAW',amount:'1000'})).status,409);
 assert.equal((await request(path,'auditor',transfer)).status,403);
 const north=await request('/api/branches/north/treasury','manager',{action:'ACCOUNT',name:'North till',kind:'CASH',opening:'0'});
 assert.equal((await request(path,'manager',{...transfer,reference:'CROSS',destinationId:north.body.accounts[0].id})).status,400);
 result=await request(path,'supervisor',{action:'EXPENSE',reference:'EXP-001',date:'2026-12-11',sourceId:till,amount:'49.90',category:'Electricity'});
 const expense=result.body.events.find(e=>e.reference==='EXP-001');
 const reversal={action:'REVERSAL',reference:'REV-001',date:'2026-12-11',reversalOf:expense.id,remarks:'Wrong amount entered'};
 assert.equal((await request(path,'supervisor',reversal)).status,403);
 result=await request(path,'manager',reversal);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.accounts.find(a=>a.id===till).balance,'749.90');
 assert.equal((await request(path,'manager',reversal)).status,200);
 assert.equal((await request(path,'manager',{...reversal,reference:'REV-002'})).status,409);
 const customers=(await request('/api/branches/central/commercial')).body.customers;
 const receipt={action:'RECEIPT',customerId:customers[0].id,reference:'LINK-001',date:'2026-12-11',amount:'50.10',treasuryAccountId:till};
 assert.equal((await request('/api/branches/central/commercial','supervisor',receipt)).status,200);
 assert.equal((await request('/api/branches/central/commercial','supervisor',receipt)).status,200);
 result=await request(path);assert.equal(result.body.accounts.find(a=>a.id===till).balance,'800.00');
 const linked=result.body.events.find(e=>e.reference==='customer/LINK-001');
 assert.equal((await request(path,'manager',{...reversal,reference:'REV-LINK',reversalOf:linked.id})).status,409);
 const suppliers=(await request('/api/branches/central/payables')).body.customers;
 const payment={...receipt,customerId:suppliers[0].id,reference:'LINK-PAY',amount:'801'};
 assert.equal((await request('/api/branches/central/payables','supervisor',payment)).status,409);
 assert.equal((await request('/api/branches/central/payables')).body.entries.some(e=>e.reference==='LINK-PAY'),false);
 assert.equal((await request('/api/branches/central/payables','supervisor',{...payment,amount:'100'})).status,200);
 result=await request(path);assert.equal(result.body.accounts.find(a=>a.id===till).balance,'700.00');
});

test('denomination cash count persists exactly, rejects invalid counts and enforces branch access',async()=>{
 const created=await request('/api/shifts','supervisor',{branchId:'central',number:'COUNT-001',openingCash:'0'});
 assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.shift.id;
 const path=`/api/shifts/${id}/cash`;
 let result=await request(path,'supervisor',{expected:'5525',denominations:{'5000':'1','500':'1','20':'1','5':'1'}});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.cash.counted,'5525.00');assert.equal(result.body.denominations['5000'],'1');
 assert.equal((await request(path,'supervisor',{expected:'0',denominations:{'100':'-1'}})).status,400);
 assert.equal((await request(path,'supervisor',{expected:'0',denominations:{'200':'1'}})).status,400);
 assert.equal((await request(path,'supervisor',{expected:'0',denominations:{'100':'1'}})).status,400);
 assert.equal((await request(path,'auditor',{expected:'0',denominations:{}})).status,403);
});

test('non-fuel inventory posts bills and cash atomically, rejects overselling and protects adjustments',async()=>{
 const path='/api/branches/central/inventory';
 const itemBody={action:'ITEM',sku:'OIL-4L',name:'Engine oil 4L',unit:'BOTTLE',reorderLevel:'2'};
 assert.equal((await request(path,'supervisor',itemBody)).status,403);
 let result=await request(path,'manager',itemBody);assert.equal(result.status,200,JSON.stringify(result.body));const item=result.body.items[0].id;
 const supplier=(await request('/api/branches/central/payables')).body.customers[0].id;
 const customer=(await request('/api/branches/central/commercial')).body.customers[0].id;
 const cash=(await request('/api/branches/central/treasury')).body.accounts.find(a=>a.name==='Till').id;
 const purchase={action:'PURCHASE',itemId:item,reference:'LUB-P1',date:'2026-12-11',quantity:'10',rate:'200',partyId:supplier};
 result=await request(path,'supervisor',purchase);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.items[0].stock,'10.000');
 assert.equal((await request('/api/branches/central/payables')).body.entries.find(e=>e.reference==='INV/LUB-P1').amount,'2000.00');
 const sale={action:'SALE',itemId:item,reference:'LUB-S1',date:'2026-12-11',quantity:'2',rate:'250.25',partyId:customer,paymentMode:'CASH',treasuryAccountId:cash};
 result=await request(path,'supervisor',sale);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.items[0].stock,'8.000');
 const balance=(await request('/api/branches/central/treasury')).body.accounts.find(a=>a.id===cash).balance;assert.equal(balance,'1200.50');
 result=await request(path,'supervisor',sale);assert.equal(result.body.movements.length,2);assert.equal((await request('/api/branches/central/treasury')).body.accounts.find(a=>a.id===cash).balance,balance);
 assert.equal((await request(path,'supervisor',{...sale,quantity:'3'})).status,409);
 assert.equal((await request(path,'supervisor',{...sale,reference:'OVERSELL',quantity:'9'})).status,409);
 assert.equal((await request(path,'supervisor',{...sale,reference:'FRACTION',quantity:'0.5'})).status,400);
 assert.equal((await request(path,'supervisor',{...sale,reference:'NO-CASH',treasuryAccountId:''})).status,400);
 const north=(await request('/api/branches/north/treasury','manager')).body.accounts[0].id;
 assert.equal((await request(path,'supervisor',{...sale,reference:'BAD-BANK',treasuryAccountId:north})).status,400);
 assert.equal((await request('/api/branches/central/commercial')).body.entries.some(e=>e.reference==='INV/BAD-BANK'),false);
 result=await request(path);assert.equal(result.body.items[0].stock,'8.000');
 const adjustment={action:'ADJUST_OUT',itemId:item,reference:'DAMAGED',date:'2026-12-11',quantity:'1',remarks:'Broken bottle recorded'};
 assert.equal((await request(path,'supervisor',adjustment)).status,403);
 result=await request(path,'manager',adjustment);assert.equal(result.status,200);assert.equal(result.body.items[0].stock,'7.000');
 assert.equal((await request(path,'auditor',sale)).status,403);
 assert.equal((await request('/api/branches/north/inventory','supervisor')).status,403);
});

test('station controls preserve price history, audit attendance corrections and complete maintenance once',async()=>{
 const path='/api/branches/central/station';
 const products=(await request(path)).body.products;
 const rate={action:'RATE',product:products[0],rate:'275.11',effectiveAt:'2026-12-11T06:00',reference:'RATE-001'};
 assert.equal((await request(path,'supervisor',rate)).status,403);
 let result=await request(path,'manager',rate);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.rates[0].effective_at,'2026-12-11T01:00:00.000Z');
 assert.equal((await request(path,'manager',rate)).body.rates.length,1);
 assert.equal((await request(path,'manager',{...rate,rate:'280'})).status,409);
 assert.equal((await request(path,'manager',{...rate,reference:'BAD-DATE',effectiveAt:'2026-02-31T06:00'})).status,400);
 result=await request(path,'manager',{action:'STAFF',code:'EMP-001',name:'Test attendant',jobTitle:'Attendant'});assert.equal(result.status,200);const staff=result.body.staff[0].id;
 const attendance={action:'ATTENDANCE',staffId:staff,date:'2026-12-11',status:'PRESENT'};
 assert.equal((await request(path,'supervisor',attendance)).status,200);
 assert.equal((await request(path,'supervisor',{...attendance,status:'ABSENT'})).status,400);
 result=await request(path,'supervisor',{...attendance,status:'LEAVE',remarks:'Approved leave correction'});assert.equal(result.status,200);assert.equal(result.body.attendance[0].status,'LEAVE');
 assert.equal((await request('/api/branches/north/station','manager',attendance)).status,400);
 const task={action:'TASK',reference:'SAFE-001',title:'Check extinguisher',category:'Safety check',dueDate:'2026-12-12'};
 result=await request(path,'manager',task);assert.equal(result.status,200,JSON.stringify(result.body));const id=result.body.tasks[0].id;
 assert.equal((await request(path,'manager',task)).body.tasks.length,1);
 const completion={action:'COMPLETE_TASK',taskId:id,completionNote:'Gauge and seal checked'};
 assert.equal((await request(path,'auditor',completion)).status,403);
 result=await request(path,'supervisor',completion);assert.equal(result.status,200);assert.equal(result.body.tasks[0].status,'DONE');
 assert.equal((await request(path,'supervisor',completion)).status,200);
 assert.equal((await request(path,'supervisor',{...completion,completionNote:'Changed completion evidence'})).status,409);
});
