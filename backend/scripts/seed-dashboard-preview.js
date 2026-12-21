/** Add clearly labeled demo operations to the isolated preview database only. */
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const session = process.argv[2];
  if (!session) throw new Error('Preview session directory required');
  const env = fs.readFileSync(path.join(session, '.env'), 'utf8');
  const dbLine = env.split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL='));
  if (!dbLine || !new URL(dbLine.slice('DATABASE_URL='.length).replace(/^"|"$/g, '')).pathname.includes('pumperp_preview_')) throw new Error('Refusing to seed a non-preview database');
  const origin = 'http://127.0.0.1:3993';
  const creds = JSON.parse(fs.readFileSync(path.join(session, 'credentials.json'), 'utf8'));
  const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(creds) });
  if (!login.ok) throw new Error(`Preview login failed: ${login.status}`);
  const { accessToken } = await login.json();
  const request = async (method, route, body) => {
    const response = await fetch(`${origin}/api${route}`, { method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${JSON.stringify(result)}`);
    return result;
  };
  const hub = await request('GET', '/organizations/hub');
  if (hub.length !== 7) throw new Error('Unexpected preview business inventory');
  const find = (type) => { const row = hub.find((company) => company.businessType === type); if (!row) throw new Error(`Missing ${type}`); return `/organizations/companies/${row.id}`; };
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  const date = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;

  const auto = find('AUTO_PARTS');
  let autoAccounts = await request('GET', `${auto}/accounts`);
  const autoAccount = async (name, type, opening = {}) => autoAccounts.find((account) => account.name === name) || await request('POST', `${auto}/accounts`, { name, type, ...opening });
  const customer = await autoAccount('Preview Fleet Workshop', 'CUSTOMER', { openingDebit: '45000' });
  const supplier = await autoAccount('Preview Parts Supplier', 'SUPPLIER', { openingCredit: '12000' });
  autoAccounts = await request('GET', `${auto}/accounts`);
  let autoItems = await request('GET', `${auto}/items`);
  const part = async (name, sku, openingQty, purchaseRate, sellingRate, reorderLevel) => autoItems.find((item) => item.sku === sku) || await request('POST', `${auto}/items`, { name, sku, category: 'Service Parts', unit: 'Pcs', openingQty, openingRate: purchaseRate, purchaseRate, sellingRate, reorderLevel });
  const oil = await part('Preview Oil Filter', 'PREV-OIL-01', '36', '850', '1250', '8');
  const brake = await part('Preview Brake Set', 'PREV-BRK-01', '24', '1800', '2600', '6');
  await part('Preview Air Filter', 'PREV-AIR-01', '5', '650', '950', '8');
  autoItems = await request('GET', `${auto}/items`);
  const autoOrders = await request('GET', `${auto}/orders`);
  if (!autoOrders.some((order) => order.notes === 'Preview wholesale commitment')) await request('POST', `${auto}/orders`, { kind: 'SALE', accountId: customer.id, businessDate: date, notes: 'Preview wholesale commitment', lines: [{ itemId: oil.id, quantity: '6', unitRate: '1250' }, { itemId: brake.id, quantity: '2', unitRate: '2600' }] });
  if (!autoOrders.some((order) => order.notes === 'Preview purchase pipeline')) await request('POST', `${auto}/orders`, { kind: 'PURCHASE', accountId: supplier.id, businessDate: date, notes: 'Preview purchase pipeline', lines: [{ itemId: oil.id, quantity: '20', unitRate: '850' }] });
  const autoMoves = await request('GET', `${auto}/stock-moves`);
  if (!autoMoves.some((move) => move.remarks === 'Preview wholesale sale')) await request('POST', `${auto}/stock-moves`, { itemId: oil.id, accountId: customer.id, kind: 'OUT', businessDate: date, quantity: '3', rate: '1250', paymentMode: 'CREDIT', remarks: 'Preview wholesale sale' });

  const asphalt = find('ASPHALT_PLANT');
  let asphaltItems = await request('GET', `${asphalt}/items`);
  const bitumen = asphaltItems.find((item) => item.sku === 'PREV-BIT-01') || await request('POST', `${asphalt}/items`, { name: 'Preview Bitumen', sku: 'PREV-BIT-01', category: 'Raw Material', unit: 'T', openingQty: '35', openingRate: '88000', purchaseRate: '88000', reorderLevel: '8' });
  const aggregate = asphaltItems.find((item) => item.sku === 'PREV-AGG-01') || await request('POST', `${asphalt}/items`, { name: 'Preview Aggregate', sku: 'PREV-AGG-01', category: 'Raw Material', unit: 'T', openingQty: '120', openingRate: '1400', purchaseRate: '1400', reorderLevel: '25' });
  const asphaltJobs = await request('GET', `${asphalt}/jobs`);
  let batch = asphaltJobs.find((job) => job.name === 'Preview Highway Mix');
  if (!batch) batch = await request('POST', `${asphalt}/jobs`, { kind: 'BATCH_MIX', name: 'Preview Highway Mix', mixGrade: 'AC-20', targetQty: '50', budgetCost: '650000', startDate: date });
  if (!asphaltJobs.some((job) => job.id === batch.id && job.entries.some((entry) => entry.description === 'Preview batch output'))) {
    await request('POST', `${asphalt}/jobs/${batch.id}/entries`, { entryType: 'MATERIAL', businessDate: date, description: 'Preview raw material cost', quantity: '1', amount: '250000', paymentMode: 'INTERNAL' });
    await request('POST', `${asphalt}/jobs/${batch.id}/entries`, { entryType: 'PRODUCTION', businessDate: date, description: 'Preview batch output', quantity: '30', rate: '0', materialsUsed: [{ itemId: bitumen.id, quantity: '2' }, { itemId: aggregate.id, quantity: '18' }] });
    await request('POST', `${asphalt}/jobs/${batch.id}/entries`, { entryType: 'DISPATCH', businessDate: date, description: 'Preview truck dispatch', quantity: '12', rate: '0' });
  }

  const contractor = find('CONTRACTOR');
  const contractorAccounts = await request('GET', `${contractor}/accounts`);
  const client = contractorAccounts.find((account) => account.name === 'Preview Highway Client') || await request('POST', `${contractor}/accounts`, { name: 'Preview Highway Client', type: 'CLIENT' });
  const contractorJobs = await request('GET', `${contractor}/jobs`);
  let project = contractorJobs.find((job) => job.name === 'Preview Road Expansion');
  if (!project) project = await request('POST', `${contractor}/jobs`, { kind: 'PROJECT', name: 'Preview Road Expansion', clientAccountId: client.id, contractValue: '5000000', budgetCost: '3200000', startDate: date });
  if (!contractorJobs.some((job) => job.id === project.id && job.entries.some((entry) => entry.description === 'Preview client milestone'))) {
    await request('POST', `${contractor}/jobs/${project.id}/entries`, { entryType: 'MATERIAL', businessDate: date, description: 'Preview site materials', amount: '310000', paymentMode: 'INTERNAL' });
    await request('POST', `${contractor}/jobs/${project.id}/entries`, { entryType: 'LABOUR', businessDate: date, description: 'Preview site labour', amount: '120000', paymentMode: 'INTERNAL' });
    await request('POST', `${contractor}/jobs/${project.id}/entries`, { entryType: 'BILL', businessDate: date, description: 'Preview client milestone', amount: '850000', paymentMode: 'CREDIT' });
    await request('POST', `${contractor}/jobs/${project.id}/entries`, { entryType: 'PAYMENT', businessDate: date, description: 'Preview client receipt', amount: '300000', paymentMode: 'CASH' });
    await request('POST', `${contractor}/jobs/${project.id}/progress`, { progressPct: '32.5' });
  }
  console.log('Isolated preview demo records added for auto parts, asphalt and contractor.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
