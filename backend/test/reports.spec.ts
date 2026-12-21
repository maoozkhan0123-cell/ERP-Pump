import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { todayPk } from '../src/common/dates';
import { createApp, createTestStation, SYS, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { PostingService } from '../src/core/posting.service';

describe('Reports & dashboard', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let posting: PostingService;
  let st: TestStation;
  let cashId: string;
  let equityId: string;
  let expenseId: string;
  let customerId: string;
  let productId: string;

  const sysId = async (key: string) => (await prisma.account.findUniqueOrThrow({ where: { stationId_systemKey: { stationId: st.stationId, systemKey: key } } })).id;
  const post = (date: string, lines: { accountId: string; debit?: string; credit?: string }[], narration: string) =>
    prisma.tx((tx) => posting.post(tx, { stationId: st.stationId, voucherType: 'JOURNAL', businessDate: new Date(`${date}T00:00:00Z`), narration, lines, userRole: 'ADMIN' }));

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    posting = app.get(PostingService);
    st = await createTestStation(app, prisma);
    cashId = await sysId(SYS.CASH_IN_HAND);
    equityId = await sysId(SYS.OPENING_EQUITY);
    expenseId = await sysId(SYS.FREIGHT_EXPENSE);
    const grpCust = await sysId(SYS.GRP_CUSTOMERS);
    customerId = (await prisma.account.create({ data: { stationId: st.stationId, code: `13${Date.now() % 100000}`, name: 'Test Customer', nature: 'ASSET', type: 'CUSTOMER', parentId: grpCust } })).id;
    productId = (await prisma.product.create({ data: { stationId: st.stationId, name: 'HSD', category: 'FUEL', avgCost: '250', stockQty: '2500', sellingRate: '280' } })).id;

    await post('2026-11-01', [{ accountId: cashId, debit: '1000' }, { accountId: equityId, credit: '1000' }], 'capital');
    await post('2026-11-02', [{ accountId: expenseId, debit: '300' }, { accountId: cashId, credit: '300' }], 'freight paid');
    await post('2026-11-03', [{ accountId: customerId, debit: '450.50' }, { accountId: cashId, credit: '450.50' }], 'loan to customer');
  });

  afterAll(async () => {
    await app.close();
  });

  it('trial balance totals are equal after postings', async () => {
    const res = await st.api.get('/api/reports/trial-balance?asOf=2026-11-30').expect(200);
    expect(res.body.totals.debit).toBe(res.body.totals.credit);
    expect(res.body.totals.debit).toBe('1000.00');
    expect(res.body.columns.map((c: { key: string }) => c.key)).toEqual(expect.arrayContaining(['account', 'debit', 'credit']));
  });

  it('general ledger shows opening and correct running balance', async () => {
    const res = await st.api.get(`/api/reports/general-ledger?accountId=${cashId}&from=2026-11-02&to=2026-11-30`).expect(200);
    const rows = res.body.rows as Record<string, string>[];
    expect(rows[0].narration).toBe('Opening balance');
    expect(rows[0].balance).toBe('1000.00');
    expect(rows[1]).toMatchObject({ credit: '300.00', balance: '700.00', drcr: 'Dr' });
    expect(rows[2]).toMatchObject({ credit: '450.50', balance: '249.50', drcr: 'Dr' });
    expect(res.body.totals.balance).toBe('249.50');
  });

  it('missing slips: 101, 102, 104 reports 103', async () => {
    const book = `B${randomUUID().slice(0, 6)}`;
    for (const slipNo of [101, 102, 104]) {
      await prisma.creditSale.create({
        data: {
          stationId: st.stationId, docNo: `CS-${slipNo}`, customerId, slipBookNo: book, slipNo, productId,
          liters: '10', rate: '280', amount: '2800', businessDate: new Date('2026-11-05T00:00:00Z'),
        },
      });
    }
    const res = await st.api.get(`/api/reports/missing-slips?slipBookNo=${book}`).expect(200);
    expect(res.body.rows.map((r: Record<string, string>) => r.slipNo)).toEqual(['103']);
  });

  it('credit sheet filters a business day and totals only posted slips', async () => {
    const book = `DAY${randomUUID().slice(0, 6)}`;
    for (const [slipNo, day, status] of [
      [1, '2026-11-06', 'POSTED'], [2, '2026-11-06', 'POSTED'],
      [3, '2026-11-07', 'POSTED'], [4, '2026-11-06', 'DELETED'],
    ] as const) {
      await prisma.creditSale.create({ data: {
        stationId: st.stationId, docNo: `${book}-${slipNo}`, customerId, slipBookNo: book, slipNo,
        productId, liters: '10', rate: '280', amount: '2800', businessDate: new Date(`${day}T00:00:00Z`), status,
      } });
    }
    const res = await st.api.get(`/api/reports/credit-sheet?from=2026-11-06&to=2026-11-06&slipBookNo=${book}`).expect(200);
    expect(res.body.rows.map((r: Record<string, string>) => r.slip)).toEqual([`${book}/1`, `${book}/2`]);
    expect(res.body.totals).toMatchObject({ liters: '20.000', amount: '5600.00' });
  });

  it('daily sales report shows test liters separately from sold liters', async () => {
    const date = new Date('2026-11-08T00:00:00Z');
    const template = await prisma.shiftTemplate.findFirstOrThrow({ where: { stationId: st.stationId } });
    const tank = await prisma.tank.create({ data: { stationId: st.stationId, name: `Daily ${randomUUID().slice(0, 6)}`, productId, capacity: '10000' } });
    const nozzle = await prisma.nozzle.create({ data: { stationId: st.stationId, unitNo: 9999, productId, tankId: tank.id } });
    const shift = await prisma.shift.create({ data: { stationId: st.stationId, templateId: template.id, docNo: 'MR-DAILY', businessDate: date, openedAt: date } });
    await prisma.nozzleReading.create({ data: {
      stationId: st.stationId, shiftId: shift.id, nozzleId: nozzle.id, fromAt: date,
      openingMeter: '1000', closingMeter: '1012', testLiters: '2', salesLiters: '10', rate: '280', amount: '2800',
    } });
    const res = await st.api.get('/api/reports/sales?from=2026-11-08&to=2026-11-08&groupBy=day').expect(200);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({ meterL: '10.000', testL: '2.000', meterAmt: '2800.00' });
    expect(res.body.totals.testL).toBe('2.000');
  });

  it('rejects lubricant products in credit fuel sales', async () => {
    const lube = await prisma.product.create({ data: { stationId: st.stationId, name: 'Engine Oil', category: 'LUBRICANT', sellingRate: '500' } });
    await st.api.post('/api/credit-sales', {
      customerId, slipBookNo: `L${randomUUID().slice(0, 6)}`, slipNo: 1,
      productId: lube.id, liters: '1', businessDate: '2026-11-09',
    }).expect(400);
  });

  it('dashboard returns tanks with correct pct', async () => {
    const lubricant = await prisma.product.create({ data: { stationId: st.stationId, name: `Engine Oil ${randomUUID().slice(0, 6)}`, category: 'LUBRICANT', unit: 'bottles', sellingRate: '500' } });
    await prisma.lubeSale.create({ data: { stationId: st.stationId, docNo: `LS-${randomUUID().slice(0, 6)}`, paymentMode: 'CASH', businessDate: todayPk(), subTotal: '1000', total: '1000', lines: { create: [{ productId: lubricant.id, qty: '2', rate: '500', amount: '1000', costRate: '400' }] } } });
    await prisma.tank.create({ data: { stationId: st.stationId, name: 'Tank D1', productId, capacity: '10000', stockQty: '2500' } });
    const res = await st.api.get('/api/dashboard').expect(200);
    const tank = res.body.tanks.find((t: { name: string }) => t.name === 'Tank D1');
    expect(tank).toMatchObject({ product: 'HSD', stockQty: '2500.000', capacity: '10000.000', pct: '25.00' });
    expect(res.body.salesTrend).toHaveLength(30);
    expect(res.body.cashInHand).toBe('249.50');
    expect(res.body.today.salesByProduct.find((row: { productId: string }) => row.productId === lubricant.id)).toMatchObject({ quantity: '2.000', unit: 'bottles' });
  });

  it('pdf and xlsx exports return files with the right content type', async () => {
    const pdf = await st.api.get('/api/reports/trial-balance?asOf=2026-11-30&format=pdf').buffer(true).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    const xlsx = await st.api.get(`/api/reports/general-ledger?accountId=${cashId}&from=2026-11-01&to=2026-11-30&format=xlsx`).buffer(true).expect(200);
    expect(xlsx.headers['content-type']).toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('a user without access to the station gets 403', async () => {
    const username = `noacc_${randomUUID().slice(0, 8)}`;
    await prisma.user.create({ data: { username, name: 'No Access', role: 'MANAGER', passwordHash: await bcrypt.hash('secret123', 4) } });
    const login = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: 'secret123' }).expect(201);
    const token = login.body.accessToken as string;
    for (const url of ['/api/reports', '/api/reports/trial-balance', '/api/dashboard']) {
      await request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${token}`).set('X-Station-Id', st.stationId).expect(403);
    }
  });

  it('rejects consolidation for an unmapped legacy station', async () => {
    await st.api.get('/api/reports/trial-balance?consolidated=true').expect(403);
  });
});
