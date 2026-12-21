/** Verify the review frontend proxies only to its demo API and the live API rejects review credentials. */
const fs = require('fs');
const path = require('path');

async function main() {
  const sessionDir = process.argv[2];
  if (!sessionDir) throw new Error('Preview session directory required');
  const { username, password } = JSON.parse(fs.readFileSync(path.join(sessionDir, 'credentials.json'), 'utf8'));
  const preview = process.argv[3] || 'http://127.0.0.1:3101';
  const login = await fetch(`${preview}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  });
  if (!login.ok) throw new Error(`Preview login failed: ${login.status}`);
  const cookie = login.headers.get('set-cookie') || '';
  if (!cookie.includes('Secure') || !cookie.includes('HttpOnly')) throw new Error('Preview login cookie is not secure');
  const body = await login.json();
  const headers = { Authorization: `Bearer ${body.accessToken}` };
  const apiGet = async (route, extra = {}) => {
    const response = await fetch(`${preview}/api${route}`, { headers: { ...headers, ...extra } });
    if (!response.ok) throw new Error(`${route} failed: ${response.status}`);
    return response.json();
  };
  const hub = await apiGet('/organizations/hub');
  if (hub.length !== 7 || hub.some((business) => !business.id || !business.name || !business.businessType || !business.active || business.branchCount < 1)) {
    throw new Error('Preview hub did not return seven isolated launchers');
  }
  const stations = await apiGet('/stations');
  if (stations.length !== 1) throw new Error(`Expected one demo pump station, found ${stations.length}`);
  const stationHeaders = { 'X-Station-Id': stations[0].id };
  const pumpDashboard = await apiGet('/dashboard', stationHeaders);
  await apiGet('/setup/status', { 'X-Station-Id': stations[0].id });
  const sales = await apiGet('/credit-sales?from=2026-12-01&to=2026-12-31', stationHeaders);
  if (!sales.length || sales.some((sale) => !sale.customerName || !sale.productName)) throw new Error('Credit sale customer/product labels are missing');
  const dips = await apiGet('/tank-dips?from=2026-12-01&to=2026-12-31', stationHeaders);
  if (!dips.length || dips.some((dip) => dip.shift && !/^\d{4}-\d{2}-\d{2}$/.test(dip.shift.businessDate))) throw new Error('Tank dip shift dates are missing');
  const closeStatus = await apiGet(`/day-close/status?date=${pumpDashboard.date}`, stationHeaders);
  if (closeStatus.pumpSalesControl !== '0.00' && closeStatus.canClose) throw new Error('Day close permits an unreconciled Pump Sales Control balance');
  if (typeof closeStatus.cashBookBalance !== 'string' || !Object.hasOwn(closeStatus, 'cashCount') || !Object.hasOwn(closeStatus, 'cashDifference')) throw new Error('Day close cash reconciliation status is missing');
  if (!closeStatus.cashCount && closeStatus.canClose) throw new Error('Day close permits a missing physical cash count');
  for (const business of hub) await apiGet(`/organizations/companies/${business.id}/dashboard`);
  const liveLogin = await fetch('http://127.0.0.1:4000/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  });
  if (liveLogin.status !== 401) throw new Error(`Live API accepted a preview login (${liveLogin.status})`);
  console.log('Preview login and secure cookies: passed');
  console.log('Preview pump dashboard, setup, seven businesses: passed');
  console.log('Preview credit labels, dip dates, day-close control and cash gate: passed');
  console.log('Live API rejects preview account: passed');
}

main().catch((error) => {
  console.error('Preview HTTP verification failed:', error.message);
  process.exitCode = 1;
});
