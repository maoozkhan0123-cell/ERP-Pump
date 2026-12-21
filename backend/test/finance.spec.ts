import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { createApp, createTestStation, sysBalance, trialBalance, SYS, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { AccountsSetupService } from '../src/core/accounts-setup.service';
import { PostingService } from '../src/core/posting.service';
import { findMissingSlips } from '../src/finance/credit-sales/missing-slips';
import { dipToLiters } from '../src/finance/common/calibration';
import { toDateOnly } from '../src/common/dates';

jest.setTimeout(600000);

let app: INestApplication;
let prisma: PrismaService;
let st: TestStation;
let setup: AccountsSetupService;
let posting: PostingService;
const ids: Record<string, string> = {};

async function sysId(key: string) {
  return setup.sysId(prisma, st.stationId, key);
}

async function account(name: string, type: string, extra: object = {}) {
  const r = await st.api.post('/api/accounts', { name, type, ...extra }).expect(201);
  return r.body.id as string;
}

beforeAll(async () => {
  ({ app, prisma } = await createApp());
  st = await createTestStation(app, prisma);
  setup = app.get(AccountsSetupService);
  posting = app.get(PostingService);
  const stationId = st.stationId;
  // master data created directly (products/tanks endpoints belong to the operations module)
  const fuel = await prisma.product.create({ data: { stationId, name: 'Super', category: 'FUEL', sellingRate: '250', purchaseRate: '240' } });
  await prisma.$transaction((tx) => setup.ensureFuelAccounts(tx, stationId, fuel));
  const tank = await prisma.tank.create({
    data: {
      stationId, name: 'Tank 1', productId: fuel.id, capacity: '30000',
      calibration: { create: [{ mm: '0', liters: '0' }, { mm: '1000', liters: '10000' }, { mm: '2000', liters: '22000' }] },
    },
  });
  const lube = await prisma.product.create({ data: { stationId, name: 'Engine Oil 1L', category: 'LUBRICANT', unit: 'Pcs', sellingRate: '1500' } });
  Object.assign(ids, { fuel: fuel.id, tank: tank.id, lube: lube.id });
  ids.supplier = await account('PSO', 'SUPPLIER');
  ids.customer = await account('Ali Transport', 'CUSTOMER', { phone: '0300-1234567', vehicleNumbers: ['LES-1234'] });
  ids.bank = await account('HBL Current', 'BANK', { bankAccountNo: '0011' });
  ids.expense = await account('Tea & Snacks', 'EXPENSE');
});

afterAll(async () => {
  await app.close();
});

describe('accounts', () => {
  it('creates under the default parent with inherited nature and finds by vehicle number', async () => {
    const acc = await st.api.get(`/api/accounts/${ids.customer}`).expect(200);
    expect(acc.body.nature).toBe('ASSET');
    const grp = await sysId(SYS.GRP_CUSTOMERS);
    const row = (await prisma.account.findUniqueOrThrow({ where: { id: ids.customer } }));
    expect(row.parentId).toBe(grp);
    const found = await st.api.get('/api/accounts/finder?q=les-12').expect(200);
    expect(found.body.map((f: { account: { id: string } }) => f.account.id)).toContain(ids.customer);
    await st.api.del(`/api/accounts/${await sysId(SYS.CASH_IN_HAND)}`).expect(400);
  });
});

describe('#10 dip interpolation (finance helper)', () => {
  it('interpolates linearly', () => {
    const rows = [{ mm: 0, liters: 0 }, { mm: 1000, liters: 10000 }, { mm: 2000, liters: 22000 }];
    expect(dipToLiters(rows, 500).toFixed(3)).toBe('5000.000');
    expect(dipToLiters(rows, 1500).toFixed(3)).toBe('16000.000');
  });
});

describe('#13 weighted-average cost', () => {
  it('averages two purchases at different rates and records decantation', async () => {
    const p1 = await st.api.post('/api/purchases', {
      supplierId: ids.supplier, invoiceNo: 'INV-1', businessDate: '2026-11-01',
      lines: [{ productId: ids.fuel, tankId: ids.tank, qty: '1000', rate: '250', dipBeforeMm: '0', dipAfterMm: '99.5' }],
    }).expect(201);
    expect(p1.body.docNo).toMatch(/^PI-/);
    expect(p1.body.journalId).toBeTruthy();
    expect(p1.body.lines[0].decantShortL).toBe('-5'); // 995 L by dip − 1000 invoiced
    await st.api.post('/api/purchases', {
      supplierId: ids.supplier, businessDate: '2026-11-01', lines: [{ productId: ids.fuel, tankId: ids.tank, qty: '1000', rate: '260' }],
    }).expect(201);
    const prod = await prisma.product.findUniqueOrThrow({ where: { id: ids.fuel } });
    expect(prod.avgCost.toFixed(4)).toBe('255.0000');
    expect(prod.stockQty.toFixed(3)).toBe('2000.000');
    expect(await sysBalance(prisma, st.stationId, `${SYS.FUEL_INVENTORY}:${ids.fuel}`)).toBe('510000');
  });
});

describe('#11 missing slips', () => {
  it('reports 103 between 101, 102, 104', async () => {
    expect(findMissingSlips([{ slipBookNo: 'A', slipNo: 101 }, { slipBookNo: 'A', slipNo: 102 }, { slipBookNo: 'A', slipNo: 104 }]).map((m) => m.slipNo)).toEqual([103]);
    for (const slipNo of [101, 102, 104]) {
      await st.api.post('/api/credit-sales', { customerId: ids.customer, slipBookNo: 'MS', slipNo, productId: ids.fuel, liters: '10', businessDate: '2026-11-02' }).expect(201);
    }
    const listed = await st.api.get('/api/credit-sales?from=2026-11-02&to=2026-11-02').expect(200);
    expect(listed.body.find((sale: { slipBookNo: string }) => sale.slipBookNo === 'MS')).toMatchObject({ customerName: 'Ali Transport', productName: 'Super' });
    await st.api.post('/api/credit-sales', { customerId: ids.customer, slipBookNo: 'MS', slipNo: 101, productId: ids.fuel, liters: '1', businessDate: '2026-11-02' }).expect(409);
    const r = await st.api.get('/api/credit-sales/missing-slips?slipBookNo=MS').expect(200);
    expect(r.body).toEqual([{ slipBookNo: 'MS', slipNo: 103, prevSlipNo: 102, nextSlipNo: 104 }]);
  });
});

describe('#12 delete voucher', () => {
  it('posts a reversal, writes a DELETE audit row and restores the ledger balance', async () => {
    const before = await st.api.get(`/api/accounts/${ids.expense}/ledger`).expect(200);
    const v = await st.api.post('/api/cash-vouchers', { type: 'EXPENSE', accountId: ids.expense, amount: '750', businessDate: '2026-11-03', narration: 'Tea' }).expect(201);
    const mid = await st.api.get(`/api/accounts/${ids.expense}/ledger`).expect(200);
    expect(Number(mid.body.closing) - Number(before.body.closing)).toBe(750);
    await st.api.del(`/api/cash-vouchers/${v.body.id}?reason=duplicate`).expect(200);
    const rev = await prisma.journal.findFirst({ where: { reversalOfId: v.body.journalId } });
    expect(rev?.voucherType).toBe('REVERSAL');
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'CashVoucher', entityId: v.body.id, action: 'DELETE' } });
    expect(audit?.before).toBeTruthy();
    const after = await st.api.get(`/api/accounts/${ids.expense}/ledger`).expect(200);
    expect(after.body.closing).toBe(before.body.closing);
    const list = await st.api.get('/api/cash-vouchers').expect(200);
    expect(list.body.find((x: { id: string }) => x.id === v.body.id)).toBeUndefined();
  });
});

describe('#8 day close', () => {
  const closedShift = async (date: string) => {
    const tpl = await prisma.shiftTemplate.findFirstOrThrow({ where: { stationId: st.stationId } });
    await prisma.shift.create({ data: {
      stationId: st.stationId, templateId: tpl.id, docNo: `DC-${date}`, businessDate: toDateOnly(date),
      openedAt: new Date(), closedAt: new Date(), status: 'CLOSED',
    } });
  };
  const countCash = async (date: string, override?: string) => {
    const cash = await st.api.get(`/api/denominations/system-cash?date=${date}`).expect(200);
    const total = Number(override ?? cash.body.systemCash);
    expect(total).toBeGreaterThanOrEqual(0);
    const notes = Math.floor(total / 5000);
    await st.api.post('/api/denominations', { businessDate: date, counts: {
      '5000': notes, coins: (total - notes * 5000).toFixed(2),
    } }).expect(201);
  };
  const meterSale = (date: string, amount: string) =>
    prisma.$transaction(async (tx) =>
      posting.post(tx, {
        stationId: st.stationId, voucherType: 'METER_SALE', businessDate: toDateOnly(date), narration: 'Meter sales',
        lines: [{ accountId: await setup.sysId(tx, st.stationId, SYS.PUMP_SALES_CONTROL), debit: amount }, { accountId: await setup.fuelSalesId(tx, st.stationId, ids.fuel), credit: amount }],
      }),
    );
  const handover = (date: string, amount: string) =>
    prisma.$transaction(async (tx) =>
      posting.post(tx, {
        stationId: st.stationId, voucherType: 'SHIFT_CLOSE', businessDate: toDateOnly(date), narration: 'Cash handover',
        lines: [{ accountId: await setup.sysId(tx, st.stationId, SYS.CASH_IN_HAND), debit: amount }, { accountId: await setup.sysId(tx, st.stationId, SYS.PUMP_SALES_CONTROL), credit: amount }],
      }),
    );

  it('leaves Pump Sales Control at 0 after a correct day', async () => {
    const date = '2026-11-10';
    await closedShift(date);
    const pscBefore = await sysBalance(prisma, st.stationId, SYS.PUMP_SALES_CONTROL);
    await meterSale(date, '500000');
    await st.api.post('/api/credit-sales', { customerId: ids.customer, slipBookNo: 'DC', slipNo: 1, productId: ids.fuel, liters: '480', businessDate: date }).expect(201); // 120,000
    await st.api.post('/api/collections', { type: 'CARD', accountId: ids.bank, amount: '30000', businessDate: date }).expect(201);
    await handover(date, '350000');
    const status = await st.api.get(`/api/day-close/status?date=${date}`).expect(200);
    expect(status.body.pumpSalesControl).toBe('0.00');
    expect(status.body.canClose).toBe(false);
    expect(status.body.cashCount).toBeNull();
    await st.api.post('/api/day-close', { businessDate: date }).expect(400);
    await countCash(date, '0');
    const wrongCount = await st.api.get(`/api/day-close/status?date=${date}`).expect(200);
    expect(wrongCount.body.canClose).toBe(false);
    expect(wrongCount.body.cashDifference).not.toBe('0.00');
    await st.api.post('/api/day-close', { businessDate: date }).expect(400);
    await countCash(date);
    const ready = await st.api.get(`/api/day-close/status?date=${date}`).expect(200);
    expect(ready.body.cashDifference).toBe('0.00');
    expect(ready.body.canClose).toBe(true);
    const r = await st.api.post('/api/day-close', { businessDate: date }).expect(201);
    expect(r.body.journalId).toBeNull();
    expect(await sysBalance(prisma, st.stationId, SYS.PUMP_SALES_CONTROL)).toBe(pscBefore);
  });

  it('blocks day close until Pump Sales Control is reconciled by a real collection', async () => {
    const date = '2026-11-11';
    await closedShift(date);
    const sxBefore = await sysBalance(prisma, st.stationId, SYS.CASH_SHORT_EXCESS);
    const pscBefore = await sysBalance(prisma, st.stationId, SYS.PUMP_SALES_CONTROL);
    await meterSale(date, '1000');
    await handover(date, '900');
    const open = await st.api.get(`/api/day-close/status?date=${date}`).expect(200);
    expect(open.body.pumpSalesControl).toBe('100.00');
    expect(open.body.canClose).toBe(false);
    await st.api.post('/api/day-close', { businessDate: date }).expect(400);
    await st.api.post('/api/day-close', { businessDate: date, remarks: 'Unexplained short' }).expect(400);
    expect(await sysBalance(prisma, st.stationId, SYS.CASH_SHORT_EXCESS)).toBe(sxBefore);
    await st.api.post('/api/collections', { type: 'CASH_SALE', amount: '100', businessDate: date, reference: 'Reconciled cash collection' }).expect(201);
    await countCash(date);
    const r = await st.api.post('/api/day-close', { businessDate: date }).expect(201);
    expect(r.body.journalId).toBeNull();
    expect(r.body.pumpControlDiff).toBe('0');
    expect(r.body.status.pumpSalesControl).toBe('0.00');
    expect(await sysBalance(prisma, st.stationId, SYS.CASH_SHORT_EXCESS)).toBe(sxBefore);
    expect(await sysBalance(prisma, st.stationId, SYS.PUMP_SALES_CONTROL)).toBe(pscBefore);
  });

  it('closed day rejects postings for non-admins; admin can reopen', async () => {
    const tag = randomUUID().slice(0, 8);
    await prisma.user.create({
      data: { username: `m_${tag}`, name: 'Manager', role: 'MANAGER', passwordHash: await bcrypt.hash('secret123', 4), stations: { create: [{ stationId: st.stationId }] } },
    });
    const login = await request(app.getHttpServer()).post('/api/auth/login').send({ username: `m_${tag}`, password: 'secret123' }).expect(201);
    const mgr = (r: request.Test) => r.set('Authorization', `Bearer ${login.body.accessToken}`).set('X-Station-Id', st.stationId);
    await mgr(request(app.getHttpServer()).post('/api/collections')).send({ type: 'CASH_SALE', amount: '100', businessDate: '2026-11-10' }).expect(403);
    await mgr(request(app.getHttpServer()).post('/api/collections')).send({ type: 'CASH_SALE', amount: '100', businessDate: '2026-11-12' }).expect(201);
    await mgr(request(app.getHttpServer()).post('/api/day-close/reopen')).send({ businessDate: '2026-11-11', reason: 'x' }).expect(403);
    await st.api.post('/api/day-close/reopen', { businessDate: '2026-11-11', reason: 'Recount' }).expect(201);
    const s = await st.api.get('/api/day-close/status?date=2026-11-11').expect(200);
    expect(s.body.closed).toBe(false);
    expect(await prisma.auditLog.count({ where: { stationId: st.stationId, entity: 'DayClose', action: 'REOPEN' } })).toBe(1);
  });
});

describe('#15 day close blocked by an open shift', () => {
  it('returns 400 while a shift of the date is OPEN', async () => {
    const date = '2026-11-15';
    const tpl = await prisma.shiftTemplate.findFirstOrThrow({ where: { stationId: st.stationId } });
    const shift = await prisma.shift.create({ data: { stationId: st.stationId, templateId: tpl.id, docNo: 'MR-T', businessDate: toDateOnly(date), openedAt: new Date(), status: 'OPEN' } });
    const s = await st.api.get(`/api/day-close/status?date=${date}`).expect(200);
    expect(s.body.canClose).toBe(false);
    expect(s.body.openShifts).toHaveLength(1);
    await st.api.post('/api/day-close', { businessDate: date }).expect(400);
    await prisma.shift.update({ where: { id: shift.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    const cash = await st.api.get(`/api/denominations/system-cash?date=${date}`).expect(200);
    await st.api.post('/api/denominations', { businessDate: date, counts: { coins: cash.body.systemCash } }).expect(201);
    await st.api.post('/api/day-close', { businessDate: date }).expect(201);
  });
});

describe('supply', () => {
  it('computes lot profit and blocks over-delivery', async () => {
    const lot = await st.api.post('/api/supply/lots', {
      lotNo: `L-${randomUUID().slice(0, 6)}`, supplierId: ids.supplier, productId: ids.fuel, qty: '10000', rate: '250', freight: '5000', otherExpense: '1000', businessDate: '2026-11-05',
    }).expect(201);
    await st.api.post('/api/supply/deliveries', { lotId: lot.body.id, customerId: ids.customer, qty: '6000', rate: '260', freight: '2000', businessDate: '2026-11-05' }).expect(201);
    await st.api.post('/api/supply/deliveries', { lotId: lot.body.id, customerId: ids.customer, qty: '4001', rate: '260', businessDate: '2026-11-05' }).expect(400);
    const p = await st.api.get(`/api/supply/lots/${lot.body.id}/profit`).expect(200);
    // 1,560,000 − 1,500,000 − (5,000 + 2,000) − 1,000
    expect(p.body.profit).toBe('52000.00');
    expect(p.body.remainingQty).toBe('4000.000');
  });
});

describe('#9 randomized transactions keep the trial balance balanced', () => {
  it('200 random postings, edits and deletes', async () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const amt = (lo: number, hi: number) => (lo + rnd() * (hi - lo)).toFixed(2);
    const date = () => `2026-10-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
    // stock lubricants so lube sales never run out
    await st.api.post('/api/purchases', { supplierId: ids.supplier, businessDate: '2026-10-01', freight: '500', lines: [{ productId: ids.lube, qty: '5000', rate: '900' }] }).expect(201);

    const docs: { url: string; id: string; mk: number }[] = [];
    let slip = 1000;
    const makers: (() => [string, object])[] = [
      () => ['/api/purchases', { supplierId: ids.supplier, businessDate: date(), freight: amt(0, 3000), tax: amt(0, 1000), lines: [{ productId: ids.fuel, tankId: ids.tank, qty: amt(100, 5000), rate: amt(240, 270) }, { productId: ids.lube, qty: String(1 + Math.floor(rnd() * 20)), rate: amt(800, 1000) }] }],
      () => ['/api/credit-sales', { customerId: ids.customer, slipBookNo: 'P9', slipNo: slip++, productId: ids.fuel, liters: amt(1, 300), rate: rnd() < 0.5 ? amt(250, 270) : undefined, businessDate: date() }],
      () => ['/api/collections', rnd() < 0.5 ? { type: 'CASH_SALE', amount: amt(100, 50000), businessDate: date() } : { type: 'CARD', accountId: ids.bank, amount: amt(100, 50000), businessDate: date() }],
      () => ['/api/lube-sales', { paymentMode: pick(['CASH', 'CREDIT', 'BANK']), customerId: ids.customer, bankAccountId: ids.bank, businessDate: date(), discount: amt(0, 100), lines: [{ productId: ids.lube, qty: String(1 + Math.floor(rnd() * 5)), rate: amt(1200, 1600) }] }],
      () => ['/api/direct-sales', { paymentMode: pick(['CASH', 'CREDIT', 'BANK']), customerId: ids.customer, bankAccountId: ids.bank, partyName: 'Walk-in', tankId: ids.tank, liters: amt(10, 500), rate: amt(250, 270), businessDate: date() }],
      () => {
        const type = pick(['CASH_IN', 'CASH_OUT', 'EXPENSE', 'BANK_DEPOSIT', 'BANK_WITHDRAWAL']);
        const accountId = type === 'EXPENSE' ? ids.expense : type.startsWith('BANK') ? ids.bank : pick([ids.customer, ids.supplier]);
        return ['/api/cash-vouchers', { type, accountId, amount: amt(10, 20000), businessDate: date(), chequeNo: type.startsWith('BANK') ? `CHQ${slip}` : undefined }];
      },
      () => {
        const a = amt(10, 10000);
        const b = amt(1, Number(a) - 1);
        const c = (Number(a) * 100 - Number(b) * 100) / 100;
        return ['/api/journal-vouchers', { businessDate: date(), narration: 'Random JV', lines: [{ accountId: ids.expense, debit: a }, { accountId: ids.supplier, credit: b }, { accountId: ids.customer, credit: c.toFixed(2) }] }];
      },
    ];

    let ok = 0;
    for (let i = 0; i < 200; i++) {
      const r = rnd();
      if (r < 0.12 && docs.length) {
        const d = pick(docs);
        const [, body] = makers[d.mk]();
        const res = await st.api.put(`${d.url}/${d.id}`, body);
        if (res.status === 200) ok++;
        else expect(res.status).toBe(400); // e.g. lube stock/edit of a deleted doc
      } else if (r < 0.2 && docs.length) {
        const idx = Math.floor(rnd() * docs.length);
        const d = docs.splice(idx, 1)[0];
        await st.api.del(`${d.url}/${d.id}?reason=random`).expect(200);
        ok++;
      } else {
        const mk = Math.floor(rnd() * makers.length);
        const [url, body] = makers[mk]();
        const res = await st.api.post(url, body);
        if (res.status !== 201) throw new Error(`${url} ${res.status} ${JSON.stringify(res.body)}`);
        docs.push({ url, id: res.body.id, mk });
        ok++;
      }
    }
    expect(ok).toBeGreaterThan(180);

    const tb = await trialBalance(prisma, st.stationId);
    expect(tb.debit).toBe(tb.credit);
    const perJournal = await prisma.journalLine.groupBy({ by: ['journalId'], where: { stationId: st.stationId }, _sum: { debit: true, credit: true } });
    for (const j of perJournal) expect(j._sum.debit!.toString()).toBe(j._sum.credit!.toString());
    // stock on the product equals the sum of its movements
    for (const productId of [ids.fuel, ids.lube]) {
      const p = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
      const mv = await prisma.stockMovement.aggregate({ where: { productId }, _sum: { qty: true } });
      expect(p.stockQty.toString()).toBe(mv._sum.qty!.toString());
    }
  });
});

describe('expense receipt + opening balances', () => {
  it('accepts a multipart expense with a receipt', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/cash-vouchers')
      .set('Authorization', `Bearer ${st.token}`)
      .set('X-Station-Id', st.stationId)
      .field('type', 'EXPENSE').field('accountId', ids.expense).field('amount', '120').field('businessDate', '2026-11-20').field('counterAccountId', '')
      .attach('receipt', Buffer.from('%PDF-1.4 test'), 'bill.pdf')
      .expect(201);
    expect(r.body.receiptUrl).toMatch(/^stored:[0-9a-f-]{36}$/);
    const file = await prisma.storedFile.findUniqueOrThrow({ where: { id: r.body.receiptUrl.slice(7) } });
    expect(Buffer.from(file.data).toString()).toBe('%PDF-1.4 test');
    await st.api.get(`/api/cash-vouchers/${r.body.id}/receipt`).expect(200);
  });

  it('posts one balanced OPENING journal with stock against Opening Balance Equity', async () => {
    const eqBefore = await sysBalance(prisma, st.stationId, SYS.OPENING_EQUITY);
    const r = await st.api.post('/api/opening-balances', {
      asOfDate: '2026-07-01',
      accounts: [{ accountId: ids.customer, amount: '5000', type: 'DR' }, { accountId: ids.supplier, amount: '2000', type: 'CR' }],
      lubricants: [{ productId: ids.lube, qty: '10', rate: '900' }],
    }).expect(201);
    expect(r.body.docNo).toMatch(/^OB-/);
    expect(Number(await sysBalance(prisma, st.stationId, SYS.OPENING_EQUITY)) - Number(eqBefore)).toBe(-12000);
    const g = await st.api.get('/api/opening-balances').expect(200);
    expect(g.body.journals.length).toBeGreaterThan(0);
  });
});
