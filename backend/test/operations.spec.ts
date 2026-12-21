import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createApp, createTestStation, sysBalance, trialBalance, SYS, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { PostingService } from '../src/core/posting.service';
import { InventoryService } from '../src/core/inventory.service';
import { AccountsSetupService } from '../src/core/accounts-setup.service';
import { pkDateTime, toDateOnly } from '../src/common/dates';
import { D } from '../src/common/decimal';
import { interpolateDip } from '../src/operations/tanks/dip.util';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await createApp());
});
afterAll(async () => {
  await app.close();
});

// ───────────────────────────── helpers ─────────────────────────────

async function product(ts: TestStation, name: string, sellingRate: string) {
  const r = await ts.api.post('/api/products', { name, category: 'FUEL', sellingRate, purchaseRate: '0' }).expect(201);
  return r.body as { id: string; name: string };
}
async function tank(ts: TestStation, name: string, productId: string, capacity = '50000') {
  const r = await ts.api.post('/api/tanks', { name, productId, capacity }).expect(201);
  return r.body as { id: string };
}
async function nozzle(ts: TestStation, unitNo: number, productId: string, tankId: string, currentMeter: string) {
  const r = await ts.api.post('/api/nozzles', { unitNo, productId, tankId, currentMeter }).expect(201);
  return r.body as { id: string };
}
async function employee(ts: TestStation, name: string) {
  const r = await ts.api.post('/api/employees', { name }).expect(201);
  return r.body as { id: string; accountId: string; account: { code: string } };
}
async function templates(ts: TestStation) {
  const r = await ts.api.get('/api/shift-templates').expect(200);
  const morning = r.body.find((t: { name: string }) => t.name === 'Morning');
  const night = r.body.find((t: { name: string }) => t.name === 'Night');
  return { morning: morning.id as string, night: night.id as string };
}
/** Opening stock with a journal (Dr Fuel Inventory / Cr Opening Equity) so the books stay balanced. */
async function receiveStock(ts: TestStation, productId: string, tankId: string, qty: string, rate: string, date: string) {
  const inv = app.get(InventoryService);
  const posting = app.get(PostingService);
  const acc = app.get(AccountsSetupService);
  await prisma.tx(async (tx) => {
    const businessDate = toDateOnly(date);
    const { value } = await inv.receive(tx, { stationId: ts.stationId, productId, tankId, qty, totalCost: D(qty).times(rate), businessDate, type: 'OPENING', sourceType: 'TestOpening', sourceId: tankId });
    await posting.post(tx, {
      stationId: ts.stationId, voucherType: 'OPENING', businessDate, sourceType: 'TestOpening', sourceId: tankId,
      lines: [
        { accountId: await acc.fuelInventoryId(tx, ts.stationId, productId), debit: value },
        { accountId: await acc.sysId(tx, ts.stationId, SYS.OPENING_EQUITY), credit: value },
      ],
    });
  });
}
type Reading = { id: string; nozzleId: string; segmentNo: number; openingMeter: string; closingMeter: string | null; salesLiters: string; rate: string; amount: string };
async function shiftDetail(ts: TestStation, id: string) {
  const r = await ts.api.get(`/api/shifts/${id}`).expect(200);
  const readings: Reading[] = r.body.groups.flatMap((g: { readings: Reading[] }) => g.readings);
  return { body: r.body, readings };
}
const eq = (a: unknown, b: string | number) => expect(D(a as string).equals(D(b))).toBe(true);

// ───────────────────────────── tests ─────────────────────────────

describe('Acceptance #1 / #2 — meter sales by product', () => {
  it('Super 739 + 1190 = 1929 L, Diesel 383 + 1258 = 1641 L, posted to PSC / Fuel Sales', async () => {
    const ts = await createTestStation(app, prisma);
    const superP = await product(ts, 'Super', '250');
    const diesel = await product(ts, 'Diesel', '270');
    const ts1 = await tank(ts, 'Super Tank', superP.id);
    const td = await tank(ts, 'Diesel Tank', diesel.id);
    const n1 = await nozzle(ts, 1, superP.id, ts1.id, '240914');
    const n2 = await nozzle(ts, 2, superP.id, ts1.id, '610498');
    const n3 = await nozzle(ts, 3, diesel.id, td.id, '157784');
    const n4 = await nozzle(ts, 4, diesel.id, td.id, '11521');
    const { morning } = await templates(ts);
    const open = await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-01' }).expect(201);
    expect(open.body.docNo).toMatch(/^MR-/);
    const { readings } = await shiftDetail(ts, open.body.id);
    const rid = (nid: string) => readings.find((r) => r.nozzleId === nid)!.id;
    eq(readings.find((r) => r.nozzleId === n1.id)!.openingMeter, 240914);
    const closings = { [n1.id]: '241653', [n2.id]: '611688', [n3.id]: '158167', [n4.id]: '12779' };
    const res = await ts.api
      .put(`/api/shifts/${open.body.id}/readings`, { readings: Object.entries(closings).map(([nid, c]) => ({ id: rid(nid), closingMeter: c, testLiters: '0' })) })
      .expect(200);
    const sGroup = res.body.groups.find((g: { productId: string }) => g.productId === superP.id);
    const dGroup = res.body.groups.find((g: { productId: string }) => g.productId === diesel.id);
    const byNozzle = (g: { readings: Reading[] }, nid: string) => g.readings.find((r) => r.nozzleId === nid)!;
    eq(byNozzle(sGroup, n1.id).salesLiters, 739);
    eq(byNozzle(sGroup, n2.id).salesLiters, 1190);
    expect(sGroup.liters).toBe('1929.000');
    expect(sGroup.amount).toBe('482250.00');
    eq(byNozzle(dGroup, n3.id).salesLiters, 383);
    eq(byNozzle(dGroup, n4.id).salesLiters, 1258);
    expect(dGroup.liters).toBe('1641.000');
    expect(dGroup.amount).toBe('443070.00');
    expect(res.body.totals.amount).toBe('925320.00');
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 925320);
    eq(await sysBalance(prisma, ts.stationId, `${SYS.FUEL_SALES}:${superP.id}`), -482250);
    eq(await sysBalance(prisma, ts.stationId, `${SYS.FUEL_SALES}:${diesel.id}`), -443070);

    // re-saving reverses and re-posts (no double counting); nozzle current meter follows the closing
    await ts.api.put(`/api/shifts/${open.body.id}/readings`, { readings: [{ id: rid(n1.id), closingMeter: '241653', testLiters: '0' }] }).expect(200);
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 925320);
    eq((await prisma.tank.findUniqueOrThrow({ where: { id: ts1.id } })).stockQty, -1929);
    eq((await prisma.nozzle.findUniqueOrThrow({ where: { id: n4.id } })).currentMeter, 12779);
    // closing < opening is rejected
    await ts.api.put(`/api/shifts/${open.body.id}/readings`, { readings: [{ id: rid(n1.id), closingMeter: '240000' }] }).expect(400);
    const tb = await trialBalance(prisma, ts.stationId);
    expect(tb.debit).toBe(tb.credit);
  });
});

describe('Acceptance #3 — test liters', () => {
  it('test liters reduce neither stock nor revenue', async () => {
    const ts = await createTestStation(app, prisma);
    const p = await product(ts, 'Super', '250');
    const t = await tank(ts, 'Super Tank', p.id);
    const n = await nozzle(ts, 1, p.id, t.id, '1000');
    await receiveStock(ts, p.id, t.id, '10000', '200', '2026-12-01');
    const { morning } = await templates(ts);
    const open = await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-02' }).expect(201);
    const { readings } = await shiftDetail(ts, open.body.id);
    await ts.api.put(`/api/shifts/${open.body.id}/readings`, { readings: [{ id: readings[0].id, closingMeter: '1100', testLiters: '5' }] }).expect(200);
    const after = await shiftDetail(ts, open.body.id);
    eq(after.readings[0].salesLiters, 95);
    eq(after.readings[0].amount, 95 * 250);
    eq((await prisma.tank.findUniqueOrThrow({ where: { id: t.id } })).stockQty, 10000 - 95);
    eq((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty, 10000 - 95);
    eq(await sysBalance(prisma, ts.stationId, `${SYS.FUEL_SALES}:${p.id}`), -(95 * 250));
    eq(await sysBalance(prisma, ts.stationId, SYS.COGS), 95 * 200);
    eq(await sysBalance(prisma, ts.stationId, `${SYS.FUEL_INVENTORY}:${p.id}`), (10000 - 95) * 200);
    // test liters cannot exceed the metered quantity
    await ts.api.put(`/api/shifts/${open.body.id}/readings`, { readings: [{ id: readings[0].id, closingMeter: '1100', testLiters: '101' }] }).expect(400);
    const tb = await trialBalance(prisma, ts.stationId);
    expect(tb.debit).toBe(tb.credit);
  });
});

describe('Acceptance #4 / #5 — shift continuity and business date', () => {
  it('morning closing meter becomes the night opening meter automatically', async () => {
    const ts = await createTestStation(app, prisma);
    const p = await product(ts, 'Super', '250');
    const t = await tank(ts, 'Super Tank', p.id);
    const n1 = await nozzle(ts, 1, p.id, t.id, '240914');
    const n2 = await nozzle(ts, 2, p.id, t.id, '610498');
    const { morning, night } = await templates(ts);
    const m = await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-04' }).expect(201);
    // only one open shift at a time
    await ts.api.post('/api/shifts/open', { templateId: night, businessDate: '2026-12-04' }).expect(400);
    const open = await ts.api.get('/api/shifts/open').expect(200);
    expect(open.body.map((s: { id: string }) => s.id)).toEqual([m.body.id]);
    const { readings } = await shiftDetail(ts, m.body.id);
    const rid = (nid: string) => readings.find((r) => r.nozzleId === nid)!.id;
    await ts.api.put(`/api/shifts/${m.body.id}/readings`, { readings: [{ id: rid(n1.id), closingMeter: '241653' }, { id: rid(n2.id), closingMeter: '611688' }] }).expect(200);
    // closing without a denomination count still works (coins = expected)
    const rec = await ts.api.get(`/api/shifts/${m.body.id}/reconciliation`).expect(200);
    expect(rec.body.cashExpected).toBe('482250.00');
    expect(rec.body.missing.nozzles).toHaveLength(0);
    expect(rec.body.missing.tanks).toHaveLength(0); // PER_DAY: dips only before the last shift of the day
    await ts.api.post(`/api/shifts/${m.body.id}/close`, { counts: { coins: rec.body.cashExpected } }).expect(201);
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 0);

    const next = await ts.api.get('/api/shifts/next').expect(200);
    expect(next.body.templateId).toBe(night);
    expect(next.body.businessDate).toBe('2026-12-04');
    eq(next.body.nozzles.find((x: { nozzleId: string }) => x.nozzleId === n1.id).openingMeter, 241653);

    const nt = await ts.api.post('/api/shifts/open', { templateId: night, businessDate: '2026-12-04' }).expect(201);
    const nd = await shiftDetail(ts, nt.body.id);
    eq(nd.readings.find((r) => r.nozzleId === n1.id)!.openingMeter, 241653);
    eq(nd.readings.find((r) => r.nozzleId === n2.id)!.openingMeter, 611688);
    // the same template/date cannot be opened twice
    await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-04' }).expect(409);
    // night is the last template of the day: closing requires the PER_DAY tank dip
    const rec2 = await ts.api.get(`/api/shifts/${nt.body.id}/reconciliation`).expect(200);
    expect(rec2.body.missing.tanks.map((x: { tankId: string }) => x.tankId)).toEqual([t.id]);
  });

  it('a night shift 18:00 Dec 10 → 06:00 Dec 11 belongs to business date Dec 10', async () => {
    const ts = await createTestStation(app, prisma);
    const p = await product(ts, 'Super', '250');
    const t = await tank(ts, 'Super Tank', p.id);
    await nozzle(ts, 1, p.id, t.id, '100');
    const { night } = await templates(ts);
    const s = await ts.api.post('/api/shifts/open', { templateId: night, businessDate: '2026-12-10' }).expect(201);
    expect(s.body.businessDate).toBe('2026-12-10');
    expect(new Date(s.body.openedAt).toISOString()).toBe('2026-12-10T13:00:00.000Z'); // 18:00 PKT
    const list = await ts.api.get('/api/shifts?from=2026-12-10&to=2026-12-10').expect(200);
    expect(list.body.map((x: { id: string }) => x.id)).toContain(s.body.id);
    const list11 = await ts.api.get('/api/shifts?from=2026-12-11&to=2026-12-11').expect(200);
    expect(list11.body).toHaveLength(0);
    const row = await prisma.shift.findUniqueOrThrow({ where: { id: s.body.id } });
    expect(row.businessDate.toISOString().slice(0, 10)).toBe('2026-12-10');
  });
});

describe('Acceptance #6 — shift reconciliation and short/excess', () => {
  async function scenario(mode: 'SHORT_EXCESS_ACCOUNT' | 'NOZZLE_MAN_ACCOUNT') {
    const ts = await createTestStation(app, prisma);
    await ts.api.patch('/api/stations/current/settings', { shortExcessMode: mode }).expect(200);
    const p = await product(ts, 'Super', '250');
    const t = await tank(ts, 'Super Tank', p.id);
    const n = await nozzle(ts, 1, p.id, t.id, '0');
    const emp = await employee(ts, 'Nozzle Man Akram');
    const { morning } = await templates(ts);
    const s = await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-05', assignments: [{ nozzleId: n.id, employeeId: emp.id }] }).expect(201);
    const { readings } = await shiftDetail(ts, s.body.id);
    await ts.api.put(`/api/shifts/${s.body.id}/readings`, { readings: [{ id: readings[0].id, closingMeter: '2000' }] }).expect(200);

    // credit sale 120,000 and card collection 30,000 against the shift (documents owned by finance; inserted directly here)
    const posting = app.get(PostingService);
    const acc = app.get(AccountsSetupService);
    await prisma.tx(async (tx) => {
      const businessDate = toDateOnly('2026-12-05');
      const custGrp = await acc.sys(tx, ts.stationId, SYS.GRP_CUSTOMERS);
      const bankGrp = await acc.sys(tx, ts.stationId, SYS.GRP_BANKS);
      const cust = await tx.account.create({ data: { stationId: ts.stationId, code: await acc.nextCode(tx, ts.stationId, custGrp.id), name: 'Customer A', nature: 'ASSET', type: 'CUSTOMER', parentId: custGrp.id } });
      const bank = await tx.account.create({ data: { stationId: ts.stationId, code: await acc.nextCode(tx, ts.stationId, bankGrp.id), name: 'HBL', nature: 'ASSET', type: 'BANK', parentId: bankGrp.id } });
      const psc = await acc.sysId(tx, ts.stationId, SYS.PUMP_SALES_CONTROL);
      const cs = await tx.creditSale.create({
        data: { stationId: ts.stationId, docNo: 'CS-T-1', customerId: cust.id, slipBookNo: 'B1', slipNo: 1, productId: p.id, liters: '480', rate: '250', amount: '120000', shiftId: s.body.id, businessDate },
      });
      const j1 = await posting.post(tx, { stationId: ts.stationId, voucherType: 'CREDIT_SALE', businessDate, sourceType: 'CreditSale', sourceId: cs.id, lines: [{ accountId: cust.id, debit: '120000' }, { accountId: psc, credit: '120000' }] });
      await tx.creditSale.update({ where: { id: cs.id }, data: { journalId: j1.id } });
      const col = await tx.collection.create({ data: { stationId: ts.stationId, docNo: 'CL-T-1', type: 'CARD', accountId: bank.id, amount: '30000', shiftId: s.body.id, businessDate } });
      const j2 = await posting.post(tx, { stationId: ts.stationId, voucherType: 'COLLECTION', businessDate, sourceType: 'Collection', sourceId: col.id, lines: [{ accountId: bank.id, debit: '30000' }, { accountId: psc, credit: '30000' }] });
      await tx.collection.update({ where: { id: col.id }, data: { journalId: j2.id } });
    });

    const rec = await ts.api.get(`/api/shifts/${s.body.id}/reconciliation`).expect(200);
    expect(rec.body.meterValue).toBe('500000.00');
    expect(rec.body.creditValue).toBe('120000.00');
    expect(rec.body.cardBankValue).toBe('30000.00');
    expect(rec.body.cashExpected).toBe('350000.00');
    expect(rec.body.missing.denomination).toBe(true);

    // 69 × 5000 + 4 × 1000 + 1 × 500 = 349,500
    const closed = await ts.api.post(`/api/shifts/${s.body.id}/close`, { counts: { '5000': 69, '1000': 4, '500': 1 }, remarks: 'handover' }).expect(201);
    expect(closed.body.status).toBe('CLOSED');
    eq(closed.body.shortExcess, -500);
    eq(closed.body.cashCounted, 349500);
    eq(closed.body.denomination.total, 349500);
    eq(closed.body.denomination.difference, -500);
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 0);
    eq(await sysBalance(prisma, ts.stationId, SYS.CASH_IN_HAND), 349500);
    const tb = await trialBalance(prisma, ts.stationId);
    expect(tb.debit).toBe(tb.credit);
    // a closed shift is locked
    await ts.api.put(`/api/shifts/${s.body.id}/readings`, { readings: [{ id: readings[0].id, closingMeter: '2001' }] }).expect(400);
    return { ts, shiftId: s.body.id, emp };
  }

  it('short 500 goes to Cash Short/Excess under the default setting; reopen reverses the close', async () => {
    const { ts, shiftId } = await scenario('SHORT_EXCESS_ACCOUNT');
    eq(await sysBalance(prisma, ts.stationId, SYS.CASH_SHORT_EXCESS), 500);

    const r = await ts.api.post(`/api/shifts/${shiftId}/reopen`, { reason: 'Recount cash' }).expect(201);
    expect(r.body.status).toBe('OPEN');
    expect(r.body.reopenCount).toBe(1);
    expect(r.body.denomination).toBeNull();
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 350000);
    eq(await sysBalance(prisma, ts.stationId, SYS.CASH_SHORT_EXCESS), 0);
    expect(await prisma.auditLog.count({ where: { stationId: ts.stationId, action: 'REOPEN', entityId: shiftId } })).toBe(1);

    await ts.api.post(`/api/shifts/${shiftId}/close`, { counts: { '5000': 70 } }).expect(201);
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 0);
    eq(await sysBalance(prisma, ts.stationId, SYS.CASH_SHORT_EXCESS), 0);
  });

  it("short 500 is charged to the nozzle man's account under NOZZLE_MAN_ACCOUNT", async () => {
    const { ts, emp } = await scenario('NOZZLE_MAN_ACCOUNT');
    eq(await sysBalance(prisma, ts.stationId, SYS.CASH_SHORT_EXCESS), 0);
    const agg = await prisma.journalLine.aggregate({ where: { accountId: emp.accountId }, _sum: { debit: true, credit: true } });
    eq(D(agg._sum.debit).minus(D(agg._sum.credit)), 500);
  });

});

describe('Acceptance #7 — rate change inside a shift', () => {
  it('a rate change at 14:00 splits the morning shift into old-rate and new-rate segments', async () => {
    const ts = await createTestStation(app, prisma);
    const p = (await ts.api.post('/api/products', { name: 'Super', category: 'FUEL' }).expect(201)).body as { id: string };
    await ts.api.post('/api/rates', { productId: p.id, sellingRate: '250', purchaseRate: '240', effectiveAt: '2026-12-01T00:00:00+05:00' }).expect(201);
    const t = await tank(ts, 'Super Tank', p.id);
    const n1 = await nozzle(ts, 1, p.id, t.id, '1000');
    const n2 = await nozzle(ts, 2, p.id, t.id, '5000');
    const { morning } = await templates(ts);
    const s = await ts.api.post('/api/shifts/open', { templateId: morning, businessDate: '2026-12-03' }).expect(201);
    let d = await shiftDetail(ts, s.body.id);
    // nozzle 2's closing is already entered before the rate change
    await ts.api.put(`/api/shifts/${s.body.id}/readings`, { readings: [{ id: d.readings.find((r) => r.nozzleId === n2.id)!.id, closingMeter: '5400' }] }).expect(200);

    const effectiveAt = pkDateTime(toDateOnly('2026-12-03'), '14:00').toISOString();
    // snapshots are mandatory for the nozzles of the product in the open shift
    await ts.api.post('/api/rates', { productId: p.id, sellingRate: '260', effectiveAt, snapshots: [{ nozzleId: n1.id, meter: '1300' }] }).expect(400);
    const rate = await ts.api
      .post('/api/rates', { productId: p.id, sellingRate: '260', effectiveAt, remarks: 'OGRA', snapshots: [{ nozzleId: n1.id, meter: '1300' }, { nozzleId: n2.id, meter: '5100' }] })
      .expect(201);
    expect(rate.body.splitShifts).toEqual([s.body.id]);

    d = await shiftDetail(ts, s.body.id);
    const seg = (nid: string, no: number) => d.readings.find((r) => r.nozzleId === nid && r.segmentNo === no)!;
    const n1s2 = seg(n1.id, 2);
    eq(n1s2.openingMeter, 1300);
    eq(n1s2.rate, 260);
    await ts.api.put(`/api/shifts/${s.body.id}/readings`, { readings: [{ id: n1s2.id, closingMeter: '1500' }] }).expect(200);

    d = await shiftDetail(ts, s.body.id);
    eq(seg(n1.id, 1).salesLiters, 300);
    eq(seg(n1.id, 1).amount, 75000);
    eq(seg(n1.id, 2).salesLiters, 200);
    eq(seg(n1.id, 2).amount, 52000);
    eq(seg(n2.id, 1).salesLiters, 100);
    eq(seg(n2.id, 1).amount, 25000);
    eq(seg(n2.id, 2).salesLiters, 300);
    eq(seg(n2.id, 2).amount, 78000);
    expect(d.body.totals.amount).toBe('230000.00');
    expect(d.body.totals.liters).toBe('900.000');
    eq(await sysBalance(prisma, ts.stationId, SYS.PUMP_SALES_CONTROL), 230000);
    eq(await sysBalance(prisma, ts.stationId, `${SYS.FUEL_SALES}:${p.id}`), -230000);
    eq((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).sellingRate, 260);
    const hist = await ts.api.get(`/api/rates?productId=${p.id}`).expect(200);
    expect(hist.body[0].sellingRate).toBe('260');
    const tb = await trialBalance(prisma, ts.stationId);
    expect(tb.debit).toBe(tb.credit);
  });
});

describe('Acceptance #10 — dip interpolation', () => {
  const chart = [
    { mm: '0', liters: '0' },
    { mm: '100', liters: '500' },
    { mm: '200', liters: '1200' },
    { mm: '300', liters: '2100' },
    { mm: '400', liters: '3200.5' },
  ];

  it('interpolates linearly and clamps outside the chart', () => {
    expect(interpolateDip(chart, '0').toFixed(3)).toBe('0.000');
    expect(interpolateDip(chart, '100').toFixed(3)).toBe('500.000');
    expect(interpolateDip(chart, '150').toFixed(3)).toBe('850.000');
    expect(interpolateDip(chart, '250').toFixed(3)).toBe('1650.000');
    expect(interpolateDip(chart, '33.3').toFixed(3)).toBe('166.500');
    expect(interpolateDip(chart, '350.5').toFixed(3)).toBe('2655.753');
    expect(interpolateDip(chart, '450').toFixed(3)).toBe('3200.500');
    expect(interpolateDip(chart, '-5').toFixed(3)).toBe('0.000');
    // order of rows does not matter
    expect(interpolateDip([...chart].reverse(), '150').toFixed(3)).toBe('850.000');
    expect(() => interpolateDip([], '10')).toThrow();
  });

  it('calibration PUT / CSV / XLSX import, convert, and dip variance posting + delete reversal', async () => {
    const ts = await createTestStation(app, prisma);
    const p = await product(ts, 'Super', '250');
    const t = await tank(ts, 'Super Tank', p.id);
    await ts.api.put(`/api/tanks/${t.id}/calibration`, { rows: chart }).expect(200);
    expect((await ts.api.get(`/api/tanks/${t.id}/convert?mm=150`).expect(200)).body.liters).toBe('850.000');
    // non-monotonic chart rejected
    await ts.api.put(`/api/tanks/${t.id}/calibration`, { rows: [{ mm: '0', liters: '10' }, { mm: '10', liters: '5' }] }).expect(400);

    const srv = app.getHttpServer();
    const csv = 'mm,liters\n0,0\n100,600\n200,1400\n';
    await request(srv).post(`/api/tanks/${t.id}/calibration/import`).set('Authorization', `Bearer ${ts.token}`).set('X-Station-Id', ts.stationId)
      .attach('file', Buffer.from(csv), 'chart.csv').expect(201);
    expect((await ts.api.get(`/api/tanks/${t.id}/convert?mm=150`).expect(200)).body.liters).toBe('1000.000');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Chart');
    ws.addRow(['MM', 'Liters']);
    for (const r of chart) ws.addRow([Number(r.mm), Number(r.liters)]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    await request(srv).post(`/api/tanks/${t.id}/calibration/import`).set('Authorization', `Bearer ${ts.token}`).set('X-Station-Id', ts.stationId)
      .attach('file', xlsx, 'chart.xlsx').expect(201);
    const cal = await ts.api.get(`/api/tanks/${t.id}/calibration`).expect(200);
    expect(cal.body).toHaveLength(5);
    expect((await ts.api.get(`/api/tanks/${t.id}/convert?mm=150`).expect(200)).body.liters).toBe('850.000');

    // book stock 1000 L @ 200; dip 150 mm = 850 L → variance −150 L (−15 %), posted as loss
    await receiveStock(ts, p.id, t.id, '1000', '200', '2026-12-08');
    await ts.api.patch('/api/stations/current/settings', { postDipVariance: true }).expect(200);
    const template = await prisma.shiftTemplate.findFirstOrThrow({ where: { stationId: ts.stationId } });
    const shift = await prisma.shift.create({ data: { stationId: ts.stationId, templateId: template.id, docNo: 'MR-DIP-TEST', businessDate: toDateOnly('2026-12-08'), openedAt: new Date(), status: 'OPEN' } });
    const dip = await ts.api.post('/api/tank-dips', { tankId: t.id, businessDate: '2026-12-08', shiftId: shift.id, dipMm: '150' }).expect(201);
    expect(dip.body.dipLiters).toBe('850');
    eq(dip.body.bookStock, 1000);
    eq(dip.body.varianceL, -150);
    eq(dip.body.variancePct, -15);
    expect(dip.body.flagged).toBe(true);
    expect(dip.body.journalId).toBeTruthy();
    expect(dip.body.businessDate).toBe('2026-12-08');
    const datedList = await ts.api.get(`/api/tank-dips?tankId=${t.id}`).expect(200);
    expect(datedList.body[0].businessDate).toBe('2026-12-08');
    expect(datedList.body[0].shift.businessDate).toBe('2026-12-08');
    eq((await prisma.tank.findUniqueOrThrow({ where: { id: t.id } })).stockQty, 850);
    eq(await sysBalance(prisma, ts.stationId, SYS.STOCK_GAIN_LOSS), 30000);

    await ts.api.del(`/api/tank-dips/${dip.body.id}?reason=wrong%20dip`).expect(200);
    eq((await prisma.tank.findUniqueOrThrow({ where: { id: t.id } })).stockQty, 1000);
    eq(await sysBalance(prisma, ts.stationId, SYS.STOCK_GAIN_LOSS), 0);
    const list = await ts.api.get(`/api/tank-dips?tankId=${t.id}`).expect(200);
    expect(list.body).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { stationId: ts.stationId, action: 'DELETE', entity: 'TankDip' } })).toBe(1);
    const tb = await trialBalance(prisma, ts.stationId);
    expect(tb.debit).toBe(tb.credit);
  });
});

describe('Acceptance #14 — station access', () => {
  it("a user without access to a station gets 403 on that station's operations endpoints", async () => {
    const a = await createTestStation(app, prisma);
    const b = await createTestStation(app, prisma);
    const srv = app.getHttpServer();
    const asA = (r: request.Test) => r.set('Authorization', `Bearer ${a.token}`).set('X-Station-Id', b.stationId);
    const gets = ['/api/products', '/api/rates', '/api/rates/current', '/api/tanks', '/api/nozzles', '/api/employees', '/api/shift-templates', '/api/shifts', '/api/shifts/open', '/api/shifts/next', '/api/tank-dips'];
    for (const u of gets) await asA(request(srv).get(u)).expect(403);
    await asA(request(srv).post('/api/products')).send({ name: 'X', category: 'FUEL' }).expect(403);
    await asA(request(srv).post('/api/shifts/open')).send({}).expect(403);
    await asA(request(srv).post('/api/tank-dips')).send({}).expect(403);
    // and the station's own user is fine
    await b.api.get('/api/products').expect(200);
  });
});
