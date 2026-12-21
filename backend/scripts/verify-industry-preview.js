/** Read-only verification of scoped industry data on the public test preview. */
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const session = process.argv[2];
  const origin = process.argv[3];
  if (!session || !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin || '')) throw new Error('Preview session and public quick tunnel URL required');
  const creds = JSON.parse(fs.readFileSync(path.join(session, 'credentials.json'), 'utf8'));
  const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(creds) });
  if (!login.ok) throw new Error(`Public preview login failed: ${login.status}`);
  const { accessToken } = await login.json();
  const get = async (route) => {
    const response = await fetch(`${origin}/api${route}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) throw new Error(`${route}: ${response.status}`);
    return response.json();
  };
  const hub = await get('/organizations/hub');
  for (const type of ['AUTO_PARTS', 'ASPHALT_PLANT', 'CONTRACTOR']) {
    const company = hub.find((row) => row.businessType === type);
    if (!company) throw new Error(`Missing ${type} business`);
    const root = `/organizations/companies/${company.id}`;
    const dashboard = await get(`${root}/dashboard`);
    if (dashboard.company.id !== company.id) throw new Error(`${type} dashboard company mismatch`);
    const resources = type === 'AUTO_PARTS' ? ['orders', 'items', 'accounts', 'stock-moves'] : type === 'ASPHALT_PLANT' ? ['jobs', 'items', 'stock-moves'] : ['jobs', 'accounts'];
    for (const resource of resources) {
      const rows = await get(`${root}/${resource}`);
      if (!Array.isArray(rows) || rows.some((row) => row.companyId && row.companyId !== company.id)) throw new Error(`${type} ${resource} is unscoped`);
    }
    if (type === 'AUTO_PARTS') {
      const orders = await get(`${root}/orders`);
      if (!orders.some((order) => order.kind === 'SALE' && order.status === 'OPEN') || !orders.some((order) => order.kind === 'PURCHASE' && order.status === 'OPEN')) throw new Error('Auto parts order pipeline missing');
    }
    if (type === 'ASPHALT_PLANT') {
      const jobs = await get(`${root}/jobs`);
      if (!jobs.some((job) => Number(job.totals.produced) > 0 && Number(job.totals.dispatched) > 0)) throw new Error('Asphalt production and dispatch missing');
    }
    if (type === 'CONTRACTOR') {
      const jobs = await get(`${root}/jobs`);
      if (!jobs.some((job) => Number(job.progressPct) > 0 && Number(job.totals.billed) > 0)) throw new Error('Contractor progress and billing missing');
    }
    console.log(`${type}: scoped dashboard and industry endpoints passed`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
