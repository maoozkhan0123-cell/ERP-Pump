import { INestApplication } from '@nestjs/common';
import { createApp, createTestStation, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { DEFAULT_MODULES } from '../src/organizations/module-registry';

describe('Petrol pump business workspace', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let user: TestStation;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    user = await createTestStation(app, prisma);
  });
  afterAll(async () => { await app.close(); });

  it('keeps financial data inside the business and blocks other business users', async () => {
    const workspace = await user.api.post('/api/organizations/workspaces', { name: 'Test Group' }).expect(201);
    const created = await user.api.post('/api/organizations/companies', {
      workspaceId: workspace.body.id,
      businessType: 'PETROL_PUMP',
      name: 'Test Pump',
      legalName: 'Test Pump',
      branch: { code: 'MAIN', name: 'Main Station' },
    }).expect(201);
    const hub = await user.api.get('/api/organizations/hub').expect(200);
    const company = hub.body.find((entry: { id: string }) => entry.id === created.body.id);
    expect(company).toMatchObject({ businessType: 'PETROL_PUMP', branchCount: 1, currency: 'PKR', role: 'ADMIN', active: true, workspaceName: 'Test Group' });
    const detail = await user.api.get(`/api/organizations/companies/${created.body.id}`).expect(200);
    const stationId = detail.body.branches[0].station.id as string;
    expect(stationId).toBeTruthy();
    const me = await user.api.get('/api/auth/me').expect(200);
    expect(me.body.stations.some((entry: { station: { id: string } }) => entry.station.id === stationId)).toBe(true);

    const accounts = await user.api.get(`/api/organizations/companies/${created.body.id}/accounts`).expect(200);
    const customerAccount = accounts.body.find((entry: { sysKey: string }) => entry.sysKey === 'WALKIN');
    await user.api.post(`/api/organizations/companies/${created.body.id}/ledger`, {
      accountId: customerAccount.id, category: 'PAYMENT_IN', amount: '600',
      businessDate: '2026-01-01', description: 'Test payment',
    }).expect(400);
    const updated = await user.api.get('/api/organizations/hub').expect(200);
    const pump = updated.body.find((entry: { id: string }) => entry.id === created.body.id);
    expect(pump).toMatchObject({ branchCount: 1, currency: 'PKR', role: 'ADMIN', active: true });
    const dashboard = await user.api.get(`/api/organizations/companies/${created.body.id}/dashboard`).expect(200);
    expect(Number(dashboard.body.kpis.cashAndBank)).toBe(0);

    const otherUser = await createTestStation(app, prisma);
    const otherHub = await otherUser.api.get('/api/organizations/hub').expect(200);
    expect(otherHub.body.some((entry: { id: string }) => entry.id === created.body.id)).toBe(false);
    await otherUser.api.get(`/api/organizations/companies/${created.body.id}`).expect(403);
    await otherUser.api.get(`/api/organizations/companies/${created.body.id}/dashboard`).expect(403);
    await otherUser.api.get(`/api/organizations/companies/${created.body.id}/accounts`).expect(403);
    await otherUser.api.get(`/api/organizations/companies/${created.body.id}/items`).expect(403);

    const username = `manager_${randomUUID().slice(0, 8)}`;
    await user.api.post(`/api/organizations/companies/${created.body.id}/staff`, {
      username, name: 'Pump Manager', password: 'secret123', role: 'MANAGER', branchIds: [created.body.branches[0].id],
    }).expect(201);
    const managerLogin = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: 'secret123' }).expect(201);
    expect(managerLogin.body.user.role).toBe('OPERATOR');
    const managerStation = managerLogin.body.user.stations.find((entry: { station: { id: string } }) => entry.station.id === stationId);
    expect(managerStation?.role).toBe('MANAGER');
  });

  it('sets up every supported business type with its own branch, modules, and accounts', async () => {
    const workspace = await user.api.post('/api/organizations/workspaces', { name: `All types ${randomUUID().slice(0, 8)}` }).expect(201);
    let foreignAccountId = '';
    for (const businessType of Object.keys(DEFAULT_MODULES) as (keyof typeof DEFAULT_MODULES)[]) {
      const created = await user.api.post('/api/organizations/companies', {
        workspaceId: workspace.body.id, businessType, name: `Test ${businessType}`,
        legalName: `Test ${businessType}`, branch: { code: 'MAIN', name: 'Main Branch' },
      }).expect(201);
      const detail = await user.api.get(`/api/organizations/companies/${created.body.id}`).expect(200);
      expect(detail.body.branches).toHaveLength(1);
      expect(detail.body.enabledModules).toEqual(DEFAULT_MODULES[businessType]);
      const accounts = await user.api.get(`/api/organizations/companies/${created.body.id}/accounts`).expect(200);
      expect(accounts.body.length).toBeGreaterThanOrEqual(6);
      if (businessType === 'PETROL_PUMP') foreignAccountId = accounts.body[0].id;
      if (businessType === 'AUTO_PARTS') {
        const item = await user.api.post(`/api/organizations/companies/${created.body.id}/items`, { name: 'Test Part' }).expect(201);
        await user.api.post(`/api/organizations/companies/${created.body.id}/stock-moves`, {
          itemId: item.body.id, accountId: foreignAccountId, kind: 'IN', businessDate: '2026-01-01', quantity: '1',
        }).expect(400);
        await user.api.post(`/api/organizations/companies/${created.body.id}/pos-bill`, {
          customerAccountId: foreignAccountId, businessDate: '2026-01-01', lines: [{ itemId: item.body.id, quantity: '1', rate: '1' }],
        }).expect(400);
      }
      if (businessType === 'CONTRACTOR') {
        await user.api.post(`/api/organizations/companies/${created.body.id}/jobs`, {
          kind: 'PROJECT', name: 'Test Project', clientAccountId: foreignAccountId, startDate: '2026-01-01',
        }).expect(400);
      }
      const dashboard = await user.api.get(`/api/organizations/companies/${created.body.id}/dashboard`).expect(200);
      expect(dashboard.body.kpis).toBeDefined();
    }
  });

  it('consolidates pump reports within one company and excludes another pump company', async () => {
    const workspace = await user.api.post('/api/organizations/workspaces', { name: `Reporting ${randomUUID().slice(0, 8)}` }).expect(201);
    const createPump = (name: string) => user.api.post('/api/organizations/companies', {
      workspaceId: workspace.body.id, businessType: 'PETROL_PUMP', name, legalName: name,
      branch: { code: 'MAIN', name: 'Main Station' },
    }).expect(201);
    const first = await createPump('Reporting Pump One');
    const second = await createPump('Reporting Pump Two');
    await user.api.post(`/api/organizations/companies/${first.body.id}/branches`, { code: 'NORTH', name: 'North Station' }).expect(201);
    const firstDetail = await user.api.get(`/api/organizations/companies/${first.body.id}`).expect(200);
    const secondDetail = await user.api.get(`/api/organizations/companies/${second.body.id}`).expect(200);
    const selected = firstDetail.body.branches[0].station;
    const sibling = firstDetail.body.branches[1].station;
    const unrelated = secondDetail.body.branches[0].station;
    const report = await request(app.getHttpServer()).get('/api/reports/trial-balance?consolidated=true')
      .set('Authorization', `Bearer ${user.token}`).set('X-Station-Id', selected.id).expect(200);
    expect(report.body.subtitle).toContain(selected.code);
    expect(report.body.subtitle).toContain(sibling.code);
    expect(report.body.subtitle).not.toContain(unrelated.code);
  });

  it('tracks scoped wholesale orders and project progress without posting accounting entries', async () => {
    const workspace = await user.api.post('/api/organizations/workspaces', { name: `Dashboard workflows ${randomUUID().slice(0, 8)}` }).expect(201);
    const parts = await user.api.post('/api/organizations/companies', { workspaceId: workspace.body.id, businessType: 'AUTO_PARTS', name: 'Order Test Parts', legalName: 'Order Test Parts', branch: { code: 'MAIN', name: 'Main' } }).expect(201);
    const other = await user.api.post('/api/organizations/companies', { workspaceId: workspace.body.id, businessType: 'AUTO_PARTS', name: 'Other Parts', legalName: 'Other Parts', branch: { code: 'MAIN', name: 'Main' } }).expect(201);
    const contractor = await user.api.post('/api/organizations/companies', { workspaceId: workspace.body.id, businessType: 'CONTRACTOR', name: 'Progress Test', legalName: 'Progress Test', branch: { code: 'MAIN', name: 'Main' } }).expect(201);
    const partsUrl = `/api/organizations/companies/${parts.body.id}`;
    const customer = (await user.api.get(`${partsUrl}/accounts`).expect(200)).body.find((entry: { sysKey: string }) => entry.sysKey === 'WALKIN');
    const item = await user.api.post(`${partsUrl}/items`, { name: 'Order Test Filter', sellingRate: '150', openingQty: '10' }).expect(201);
    const foreignItem = await user.api.post(`/api/organizations/companies/${other.body.id}/items`, { name: 'Foreign Filter' }).expect(201);
    const before = await user.api.get(`${partsUrl}/dashboard`).expect(200);
    const payload = { kind: 'SALE', accountId: customer.id, businessDate: '2026-12-20', lines: [{ itemId: item.body.id, quantity: '2', unitRate: '150' }] };
    await user.api.post(`${partsUrl}/orders`, { ...payload, lines: [{ itemId: foreignItem.body.id, quantity: '2', unitRate: '150' }] }).expect(400);
    const created = await user.api.post(`${partsUrl}/orders`, payload).expect(201);
    const rows = await user.api.get(`${partsUrl}/orders`).expect(200);
    expect(rows.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.body.id, total: '300', status: 'OPEN' })]));
    const otherRows = await user.api.get(`/api/organizations/companies/${other.body.id}/orders`).expect(200);
    expect(otherRows.body.some((entry: { id: string }) => entry.id === created.body.id)).toBe(false);
    await user.api.post(`${partsUrl}/orders/${created.body.id}/status`, { status: 'COMPLETED' }).expect(201);
    const after = await user.api.get(`${partsUrl}/dashboard`).expect(200);
    expect(after.body.kpis.cashAndBank).toBe(before.body.kpis.cashAndBank);
    expect(after.body.kpis.stockValue).toBe(before.body.kpis.stockValue);
    const outsider = await createTestStation(app, prisma);
    await outsider.api.get(`${partsUrl}/orders`).expect(403);
    await outsider.api.get(`${partsUrl}/dashboard`).expect(403);
    const job = await user.api.post(`/api/organizations/companies/${contractor.body.id}/jobs`, { kind: 'PROJECT', name: 'Progress Test Project', startDate: '2026-12-20' }).expect(201);
    await user.api.post(`/api/organizations/companies/${contractor.body.id}/jobs/${job.body.id}/progress`, { progressPct: '105' }).expect(400);
    await user.api.post(`/api/organizations/companies/${contractor.body.id}/jobs/${job.body.id}/progress`, { progressPct: '42.5' }).expect(201);
    const projects = await user.api.get(`/api/organizations/companies/${contractor.body.id}/jobs`).expect(200);
    expect(Number(projects.body.find((entry: { id: string }) => entry.id === job.body.id).progressPct)).toBe(42.5);
    await outsider.api.post(`/api/organizations/companies/${contractor.body.id}/jobs/${job.body.id}/progress`, { progressPct: '99' }).expect(403);
  });
});
