import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createTestStation, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Person khata', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let st: TestStation;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    st = await createTestStation(app, prisma);
  });
  afterAll(async () => { await app.close(); });

  it('tracks worker fuel, payment, due and a bill inside the correct account', async () => {
    const worker = await st.api.post('/api/employees', { name: 'Driver Ali', designation: 'Driver', active: true }).expect(201);
    const accountId = worker.body.accountId as string;
    const fuel = await prisma.product.create({ data: { stationId: st.stationId, name: 'Diesel', category: 'FUEL', sellingRate: '250' } });
    await st.api.post('/api/credit-sales', {
      customerId: accountId, productId: fuel.id, liters: '10', slipBookNo: 'WORKERS', slipNo: 1,
      businessDate: '2026-12-10',
    }).expect(201);
    await st.api.post(`/api/khata/${accountId}/payments`, {
      amount: '1000', businessDate: '2026-12-10', note: 'Paid by Ali',
    }).expect(201);

    const summary = await st.api.get(`/api/khata/${accountId}?from=2026-12-10&to=2026-12-10`).expect(200);
    expect(summary.body).toMatchObject({ due: '1500.00', fuelLiters: '10.000', fuelAmount: '2500.00', received: '1000.00' });
    expect(summary.body.daily).toEqual([{ date: '2026-12-10', product: 'Diesel', liters: '10.000', amount: '2500.00' }]);
    expect(summary.body.payments).toHaveLength(1);
    expect(summary.body.ledger.at(-1).balance).toBe('1500.00');

    const auth = (r: request.Test) => r.set('Authorization', `Bearer ${st.token}`).set('X-Station-Id', st.stationId);
    const bad = auth(request(app.getHttpServer()).post(`/api/khata/${accountId}/attachments`))
      .field('businessDate', '2026-12-10').attach('file', Buffer.from('not an image'), 'bill.png');
    await bad.expect(400);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('bill')]);
    const upload = await auth(request(app.getHttpServer()).post(`/api/khata/${accountId}/attachments`))
      .field('businessDate', '2026-12-10').field('note', 'Diesel bill').attach('file', png, 'diesel.png').expect(201);
    const attachmentId = upload.body.id as string;
    const withBill = await st.api.get(`/api/khata/${accountId}?from=2026-12-10&to=2026-12-10`).expect(200);
    expect(withBill.body.attachments).toMatchObject([{ id: attachmentId, originalName: 'diesel.png', note: 'Diesel bill' }]);
    await st.api.get(`/api/khata/${accountId}/attachments/${attachmentId}/file`).expect(200);

    const other = await st.api.post('/api/khata/people', { name: 'Other Customer' }).expect(201);
    await st.api.get(`/api/khata/${other.body.id}/attachments/${attachmentId}/file`).expect(404);
    await st.api.del(`/api/khata/${accountId}/attachments/${attachmentId}`).expect(200);
    await st.api.get(`/api/khata/${accountId}/attachments/${attachmentId}/file`).expect(404);
  });

  it('lets a counter operator add a person and record their payment', async () => {
    const operator = await createTestStation(app, prisma, 'OPERATOR');
    const person = await operator.api.post('/api/khata/people', { name: 'Counter Customer' }).expect(201);
    await operator.api.post(`/api/khata/${person.body.id}/payments`, {
      businessDate: '2026-12-11', amount: '300', note: 'Advance paid',
    }).expect(201);
    const detail = await operator.api.get(`/api/khata/${person.body.id}?from=2026-12-11&to=2026-12-11`).expect(200);
    expect(detail.body).toMatchObject({ received: '300.00', advance: '300.00', due: '0.00' });
    const foreign = await st.api.get('/api/khata').expect(200);
    await operator.api.get(`/api/khata/${foreign.body[0].id}`).expect(404);
  });

  it('keeps a worker khata when the only record is an uploaded bill', async () => {
    const worker = await st.api.post('/api/employees', { name: 'Worker With Bill', active: true }).expect(201);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('bill')]);
    const upload = await request(app.getHttpServer()).post(`/api/khata/${worker.body.accountId}/attachments`)
      .set('Authorization', `Bearer ${st.token}`).set('X-Station-Id', st.stationId)
      .field('businessDate', '2026-12-12').attach('file', png, 'worker.png').expect(201);
    const removed = await st.api.del(`/api/employees/${worker.body.id}`).expect(200);
    expect(removed.body).toMatchObject({ deleted: false, deactivated: true });
    const detail = await st.api.get(`/api/khata/${worker.body.accountId}`).expect(200);
    expect(detail.body.attachments).toEqual(expect.arrayContaining([expect.objectContaining({ id: upload.body.id })]));
    await st.api.del(`/api/khata/${worker.body.accountId}/attachments/${upload.body.id}`).expect(200);
  });
});
