/**
 * Demo data: 7 days of realistic activity entered through the REAL API (so every journal,
 * stock movement and balance is produced by the actual business logic).
 * Requires the backend running on :4000 and the base seed (pnpm seed).
 * Run: node scripts/seed-demo.mjs
 */
const API = process.env.API || 'http://localhost:4000/api';
let token = '';
let station = '';

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(station ? { 'X-Station-Id': station } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} â†’ ${res.status}: ${data?.message ?? text}`);
  return data;
}
const get = (p) => call('GET', p);
const post = (p, b) => call('POST', p, b);
const put = (p, b) => call('PUT', p, b);

// deterministic pseudo-random
let seed = 20261211;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const between = (a, b) => Math.round(a + rnd() * (b - a));

const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => ymd(new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000));

/** Split an amount (string, 2dp) into note counts + coins, using integer paise (no floats). */
function denominate(amountStr, shortRs = 0) {
  const [r, p = '0'] = String(amountStr).split('.');
  let paise = BigInt(r) * 100n + BigInt((p + '00').slice(0, 2)) - BigInt(shortRs) * 100n;
  if (paise < 0n) paise = 0n;
  const counts = {};
  for (const note of [5000, 1000, 500, 100, 50, 20, 10]) {
    const n = paise / BigInt(note * 100);
    counts[String(note)] = Number(n);
    paise -= n * BigInt(note * 100);
  }
  counts.coins = `${paise / 100n}.${String(paise % 100n).padStart(2, '0')}`;
  return counts;
}

/** Inverse of the calibration chart: liters â†’ mm (linear). */
function litersToMm(rows, liters) {
  const pts = rows.map((x) => ({ mm: Number(x.mm), l: Number(x.liters) })).sort((a, b) => a.mm - b.mm);
  for (let i = 1; i < pts.length; i++) {
    if (liters <= pts[i].l) {
      const a = pts[i - 1], b = pts[i];
      return (a.mm + ((liters - a.l) * (b.mm - a.mm)) / (b.l - a.l)).toFixed(1);
    }
  }
  return pts[pts.length - 1].mm.toFixed(1);
}

async function main() {
  const login = await post('/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD || 'admin123' });
  token = login.accessToken;
  const stations = await get('/stations');
  station = stations.find((s) => s.code === 'LUCKY')?.id ?? stations[0].id;

  if ((await get('/shifts')).length) {
    console.log('Demo data already present (shifts exist). Nothing to do.');
    return;
  }

  const products = await get('/products');
  const fuel = Object.fromEntries(products.filter((p) => p.category === 'FUEL').map((p) => [p.code, p]));
  const lubes = products.filter((p) => p.category === 'LUBRICANT');
  const tanks = await get('/tanks');
  const tankOf = (code) => tanks.find((t) => (t.productId ?? t.product?.id) === fuel[code].id);
  const nozzles = (await get('/nozzles')).sort((a, b) => a.unitNo - b.unitNo);
  const employees = await get('/employees');
  const accounts = await get('/accounts?leafOnly=true');
  const acct = (name) => accounts.find((a) => a.name === name);
  const pso = acct('Pakistan State Oil (PSO)');
  const bank = accounts.find((a) => a.type === 'BANK');
  const cash = accounts.find((a) => a.name === 'Cash in Hand');
  const customers = accounts.filter((a) => a.type === 'CUSTOMER');
  const electricity = acct('Electricity');
  const generator = acct('Generator Fuel');
  const salaries = acct('Salaries & Wages');
  const templates = (await get('/shift-templates')).sort((a, b) => a.sequence - b.sequence);

  const today = ymd(new Date(Date.now() + 5 * 3600000)); // Asia/Karachi date
  const start = addDays(today, -7);
  const openingDate = addDays(start, -1);

  // â”€â”€ Opening balances (go-live) â”€â”€
  const meterStart = { 1: '240914', 2: '610498', 3: '85230', 4: '157784', 5: '11521' };
  await post('/opening-balances', {
    asOfDate: openingDate,
    accounts: [
      { accountId: cash.id, amount: '250000', type: 'DR' },
      { accountId: bank.id, amount: '1850000', type: 'DR' },
      { accountId: pso.id, amount: '950000', type: 'CR' },
      { accountId: customers[0].id, amount: '185000', type: 'DR' },
      { accountId: customers[1].id, amount: '320000', type: 'DR' },
    ],
    tanks: [
      { tankId: tankOf('PMG').id, qty: '16500', rate: fuel.PMG.purchaseRate },
      { tankId: tankOf('HOBC').id, qty: '6200', rate: fuel.HOBC.purchaseRate },
      { tankId: tankOf('HSD').id, qty: '27000', rate: fuel.HSD.purchaseRate },
    ],
    lubricants: lubes.map((l, i) => ({ productId: l.id, qty: String([24, 48, 10, 30][i] ?? 20), rate: l.purchaseRate })),
    meters: nozzles.map((n) => ({ nozzleId: n.id, meter: meterStart[n.unitNo] ?? '0' })),
  });
  console.log('Opening balances posted as of', openingDate);

  // liters per shift per nozzle (unitNo â†’ [min,max])
  const volume = { 1: [650, 900], 2: [900, 1300], 3: [120, 260], 4: [350, 600], 5: [1000, 1500] };
  let slipNo = 101;

  async function runShift(date, tpl, { close = true, short = 0 } = {}) {
    const assignments = nozzles.map((n, i) => ({ nozzleId: n.id, employeeId: employees[(i + (tpl.sequence === 2 ? 2 : 0)) % employees.length].id }));
    const shift = await post('/shifts/open', { templateId: tpl.id, businessDate: date, assignments });
    const detail = await get(`/shifts/${shift.id}`);
    const readings = detail.groups.flatMap((g) => g.readings);

    // credit sales (slip based) + card collection + lubricant sale during the shift
    for (let k = 0; k < 2; k++) {
      const cust = customers[k % customers.length];
      const prod = k === 0 ? fuel.HSD : fuel.PMG;
      await post('/credit-sales', {
        customerId: cust.id, vehicleNo: cust.vehicleNumbers?.[0] ?? null, slipBookNo: 'B-1', slipNo: slipNo++,
        productId: prod.id, liters: String(between(40, 180)), shiftId: shift.id, employeeId: assignments[k].employeeId, businessDate: date,
      });
    }
    await post('/collections', { type: 'CARD', accountId: bank.id, amount: String(between(8, 25) * 1000), reference: `POS-${between(1000, 9999)}`, shiftId: shift.id, businessDate: date });
    const lube = lubes[between(0, lubes.length - 1)];
    await post('/lube-sales', { paymentMode: 'CASH', businessDate: date, shiftId: shift.id, discount: '0', lines: [{ productId: lube.id, qty: '1', rate: lube.sellingRate }] });

    if (!close) return shift;

    // closing meters (Super nozzle 1 gets 2 L test on mornings)
    await put(`/shifts/${shift.id}/readings`, {
      readings: readings.map((r) => {
        const [a, b] = volume[r.unitNo] ?? [200, 400];
        const liters = between(a, b);
        const test = r.unitNo === 1 && tpl.sequence === 1 ? 2 : 0;
        return { id: r.id, closingMeter: String(Number(r.openingMeter) + liters + test), testLiters: String(test), employeeId: r.employeeId };
      }),
    });

    // daily dips before closing the last shift of the day
    if (tpl.sequence === templates.length) {
      for (const t of await get('/tanks')) {
        const cal = await get(`/tanks/${t.id}/calibration`);
        const rows = Array.isArray(cal) ? cal : cal.rows;
        const book = Number(t.stockQty);
        const dipL = Math.max(0, book + between(-25, 15));
        await post('/tank-dips', { tankId: t.id, businessDate: date, shiftId: shift.id, dipMm: litersToMm(rows, dipL) });
      }
    }
    const rec = await get(`/shifts/${shift.id}/reconciliation`);
    await post(`/shifts/${shift.id}/close`, { counts: denominate(rec.cashExpected, short), remarks: short ? `Short Rs ${short}` : 'Cash handed over' });
    return shift;
  }

  for (let d = 0; d < 7; d++) {
    const date = addDays(start, d);
    // purchases every third day
    if (d % 3 === 0) {
      await post('/purchases', {
        supplierId: pso.id, invoiceNo: `PSO-${88000 + d}`, businessDate: date, tankerNo: `TLR-${between(100, 999)}`, freight: '6500', tax: '0',
        lines: [
          { productId: fuel.PMG.id, tankId: tankOf('PMG').id, qty: '7500', rate: fuel.PMG.purchaseRate },
          { productId: fuel.HSD.id, tankId: tankOf('HSD').id, qty: '10000', rate: fuel.HSD.purchaseRate },
        ],
      });
    }
    if (d === 2) {
      await post('/purchases', { supplierId: pso.id, invoiceNo: 'PSO-HOBC-1', businessDate: date, tankerNo: 'TLR-552', freight: '2500', tax: '0', lines: [{ productId: fuel.HOBC.id, tankId: tankOf('HOBC').id, qty: '3000', rate: fuel.HOBC.purchaseRate }] });
    }

    await runShift(date, templates[0], { short: d === 3 ? 500 : 0 });
    await runShift(date, templates[1]);

    // daily expenses + bank deposit
    await post('/cash-vouchers', { type: 'EXPENSE', accountId: electricity.id, amount: String(between(3, 7) * 1000), businessDate: date, narration: 'WAPDA / electricity' });
    if (d % 2 === 1) await post('/cash-vouchers', { type: 'EXPENSE', accountId: generator.id, amount: String(between(4, 9) * 1000), businessDate: date, narration: 'Generator diesel' });
    if (d === 3) await post('/cash-vouchers', { type: 'BANK_TRANSFER', accountId: pso.id, counterAccountId: bank.id, amount: '6000000', chequeNo: 'CHQ-118842', businessDate: date, narration: 'Cheque to PSO against invoices' }).catch(async () => post('/journal-vouchers', { businessDate: date, narration: 'Cheque to PSO against invoices', lines: [{ accountId: pso.id, debit: '6000000', credit: '0' }, { accountId: bank.id, debit: '0', credit: '6000000' }] }));
    await post('/cash-vouchers', { type: 'BANK_DEPOSIT', accountId: bank.id, amount: String(between(1200, 1600) * 1000), chequeNo: `DS-${between(10000, 99999)}`, businessDate: date, narration: 'Daily cash deposit' });
    if (d === 4) await post('/cash-vouchers', { type: 'CASH_IN', accountId: customers[0].id, amount: '150000', businessDate: date, narration: 'Received from customer against credit' });
    if (d === 5) {
      await post('/cash-vouchers', { type: 'CASH_OUT', accountId: pso.id, amount: '4500000', businessDate: date, narration: 'Payment to PSO' });
      await post('/direct-sales', { paymentMode: 'CREDIT', customerId: customers[1].id, partyName: customers[1].name, vehicleNo: 'BOWSER-1', tankId: tankOf('HSD').id, liters: '800', rate: fuel.HSD.sellingRate, businessDate: date, remarks: 'Bowser supply to mill' });
      await post('/journal-vouchers', {
        businessDate: date, narration: 'Salary advance to nozzle man',
        lines: [{ accountId: accounts.find((a) => a.name === employees[0].name).id, debit: '10000', credit: '0' }, { accountId: cash.id, debit: '0', credit: '10000' }],
      });
      const lot = await post('/supply/lots', { lotNo: 'LOT-001', supplierId: pso.id, productId: fuel.HSD.id, qty: '20000', rate: '262.00', freight: '35000', otherExpense: '4000', vehicleNo: 'TLR-901', businessDate: date });
      await post('/supply/deliveries', { lotId: lot.id, customerId: customers[1].id, qty: '20000', rate: '268.50', freight: '0', vehicleNo: 'TLR-901', businessDate: date });
    }
    if (d === 6) await post('/cash-vouchers', { type: 'EXPENSE', accountId: salaries.id, amount: '120000', businessDate: date, narration: 'Staff salaries' });

    await post('/denominations', { businessDate: date, counts: denominate((await get(`/denominations/system-cash?date=${date}`)).systemCash ?? '0'), remarks: 'End of day count' }).catch(() => {});
    await post('/day-close', { businessDate: date, remarks: 'Day closed' });
    console.log('Day done:', date);
  }

  // today: morning shift open with a few credit sales (live view on the dashboard)
  await runShift(today, templates[0], { close: false });
  console.log('Today', today, ': morning shift left OPEN for live entry.');
  console.log('Demo data complete.');
}

main().catch((e) => {
  console.error('Demo seed failed:', e.message);
  process.exit(1);
});
