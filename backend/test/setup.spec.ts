import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { createApp, createTestStation, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Buyer setup import', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let st: TestStation;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    st = await createTestStation(app, prisma);
  });
  afterAll(async () => { await app.close(); });

  const upload = (file: Buffer, filename: string, commit = false, kind = 'Products') =>
    request(app.getHttpServer()).post(`/api/setup/import?commit=${commit}&kind=${kind}`)
      .set('Authorization', `Bearer ${st.token}`).set('X-Station-Id', st.stationId)
      .attach('file', file, filename);

  it('previews errors, imports linked records atomically and protects station scope', async () => {
    const workbook = new ExcelJS.Workbook();
    const product = workbook.addWorksheet('Products');
    product.addRow(['name', 'category', 'code', 'unit', 'brand', 'packSize', 'barcode', 'reorderLevel', 'sellingRate', 'purchaseRate']);
    product.addRow(['Diesel', 'FUEL', 'DIE', 'Ltr', '', '', '', '100', '250', '220']);
    const tanks = workbook.addWorksheet('Tanks');
    tanks.addRow(['name', 'product', 'capacity', 'deadStock']);
    tanks.addRow(['T1', 'Diesel', '10000', '100']);
    const nozzles = workbook.addWorksheet('Nozzles');
    nozzles.addRow(['unitNo', 'name', 'product', 'tank', 'currentMeter']);
    nozzles.addRow([1, 'N1', 'Diesel', 'Wrong tank', '123']);
    const employees = workbook.addWorksheet('Employees');
    employees.addRow(['name', 'designation', 'phone', 'cnic']);
    employees.addRow(['Ali', 'Nozzle Man', '03001234567', '']);
    const customers = workbook.addWorksheet('Customers');
    customers.addRow(['name', 'phone', 'cnic', 'address', 'vehicleNumbers', 'creditLimit']);
    customers.addRow(['Transport Co', '', '', '', 'ABC-1, ABC-2', '50000']);
    const invalid = Buffer.from(await workbook.xlsx.writeBuffer());
    const bad = await upload(invalid, 'setup.xlsx', true).expect(201);
    expect(bad.body.errors[0]).toContain('Wrong tank');
    expect(await prisma.product.count({ where: { stationId: st.stationId } })).toBe(0);

    nozzles.getRow(2).getCell(4).value = 'T1';
    const valid = Buffer.from(await workbook.xlsx.writeBuffer());
    const preview = await upload(valid, 'setup.xlsx').expect(201);
    expect(preview.body).toMatchObject({ preview: true, counts: { Products: 1, Tanks: 1, Nozzles: 1, Employees: 1, Customers: 1 }, errors: [] });
    expect(await prisma.product.count({ where: { stationId: st.stationId } })).toBe(0);
    const saved = await upload(valid, 'setup.xlsx', true).expect(201);
    expect(saved.body.preview).toBe(false);
    const status = await st.api.get('/api/setup/status').expect(200);
    expect(status.body).toMatchObject({ fuelProducts: 1, tanks: 1, nozzles: 1, employees: 1, customers: 1 });
    const fuel = await prisma.product.findFirstOrThrow({ where: { stationId: st.stationId, name: 'Diesel' } });
    expect(await prisma.account.count({ where: { stationId: st.stationId, systemKey: `FUEL_SALES:${fuel.id}` } })).toBe(1);
    const duplicate = await upload(valid, 'setup.xlsx', true).expect(201);
    expect(duplicate.body.errors.length).toBeGreaterThan(0);
    expect(await prisma.product.count({ where: { stationId: st.stationId } })).toBe(1);

    const other = await createTestStation(app, prisma);
    const otherStatus = await other.api.get('/api/setup/status').expect(200);
    expect(otherStatus.body.products).toBe(0);
  });

  it('accepts CSV for a selected sheet and restricts setup to managers/admins', async () => {
    const template = await st.api.get('/api/setup/template').buffer(true).parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
      res.on('error', (error) => callback(error, null));
    }).expect(200);
    expect(template.headers['content-type']).toContain('spreadsheetml.sheet');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(template.body);
    expect(workbook.getWorksheet('Products')?.getRow(1).getCell(1).value).toBe('name');
    const csv = Buffer.from('name,designation,phone,cnic\nSara,Cashier,,\n');
    const result = await upload(csv, 'workers.csv', true, 'Employees').expect(201);
    expect(result.body).toMatchObject({ preview: false, counts: { Employees: 1 } });
    const operator = await createTestStation(app, prisma, 'OPERATOR');
    await operator.api.get('/api/setup/status').expect(403);
  });
});
