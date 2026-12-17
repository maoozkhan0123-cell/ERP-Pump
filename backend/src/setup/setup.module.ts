import { BadRequestException, Controller, Get, Module, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsSetupService, SYS } from '../core/accounts-setup.service';
import { AuditService } from '../core/audit.service';
import { Ctx, ReqCtx, Roles, StationId } from '../common/auth.decorators';
import { P } from '../common/decimal';

type SheetName = 'Products' | 'Tanks' | 'Nozzles' | 'Employees' | 'Customers' | 'Suppliers';
type RowData = { line: number; values: Record<string, string> };
const HEADERS: Record<SheetName, string[]> = {
  Products: ['name', 'category', 'code', 'unit', 'brand', 'packSize', 'barcode', 'reorderLevel', 'sellingRate', 'purchaseRate'],
  Tanks: ['name', 'product', 'capacity', 'deadStock'],
  Nozzles: ['unitNo', 'name', 'product', 'tank', 'currentMeter'],
  Employees: ['name', 'designation', 'phone', 'cnic'],
  Customers: ['name', 'phone', 'cnic', 'address', 'vehicleNumbers', 'creditLimit'],
  Suppliers: ['name', 'phone', 'cnic', 'address'],
};
const KINDS = Object.keys(HEADERS) as SheetName[];
const valueOf = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('text' in v) return String(v.text ?? '').trim();
    if ('result' in v) return String(v.result ?? '').trim();
    if ('richText' in v) return v.richText.map((x) => x.text).join('').trim();
  }
  return String(v).trim();
};
const decimal = (v: string, label: string, required = false) => {
  const s = v.replace(/,/g, '');
  if (!s) {
    if (required) throw new Error(`${label} is required`);
    return '0';
  }
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`${label} must be a non-negative number`);
  return s;
};
const required = (v: string, label: string) => {
  if (!v) throw new Error(`${label} is required`);
  return v;
};

@ApiTags('setup')
@Roles('ADMIN', 'MANAGER')
@Controller('setup')
export class SetupController {
  constructor(private prisma: PrismaService, private accounts: AccountsSetupService, private audit: AuditService) {}

  @Get('status')
  async status(@StationId() stationId: string) {
    const [station, products, tanks, nozzles, employees, customers, suppliers, users, openings] = await Promise.all([
      this.prisma.station.findUniqueOrThrow({ where: { id: stationId }, select: { id: true, name: true, code: true, address: true, phone: true } }),
      this.prisma.product.findMany({ where: { stationId, active: true }, select: { id: true, category: true, sellingRate: true } }),
      this.prisma.tank.findMany({ where: { stationId, active: true }, select: { id: true, _count: { select: { calibration: true } } } }),
      this.prisma.nozzle.count({ where: { stationId, active: true } }),
      this.prisma.employee.count({ where: { stationId, active: true } }),
      this.prisma.account.count({ where: { stationId, type: 'CUSTOMER', active: true, deletedAt: null } }),
      this.prisma.account.count({ where: { stationId, type: 'SUPPLIER', active: true, deletedAt: null } }),
      this.prisma.userStation.count({ where: { stationId, user: { active: true } } }),
      this.prisma.journal.count({ where: { stationId, voucherType: 'OPENING' } }),
    ]);
    return {
      station,
      products: products.length,
      fuelProducts: products.filter((p) => p.category === 'FUEL').length,
      unratedFuelProducts: products.filter((p) => p.category === 'FUEL' && p.sellingRate.lte(0)).length,
      tanks: tanks.length,
      tanksWithoutCalibration: tanks.filter((t) => t._count.calibration < 2).length,
      nozzles, employees, customers, suppliers, users, openings,
    };
  }

  @Get('template')
  async template(@Res() res: Response) {
    const wb = new ExcelJS.Workbook();
    const guide = wb.addWorksheet('Instructions');
    guide.addRow(['Fill one row per record. Import order: Products, Tanks, Nozzles, Employees, Customers, Suppliers.']);
    guide.addRow(['Product and tank names in later sheets must match earlier sheets exactly.']);
    guide.addRow(['Opening stock, meter readings, and old dues are posted on Opening Balances after import.']);
    guide.addRow(['Leave unused sheets empty. Keep the header row unchanged.']);
    for (const name of KINDS) {
      const sheet = wb.addWorksheet(name);
      sheet.addRow(HEADERS[name]);
      sheet.getRow(1).font = { bold: true };
      sheet.columns.forEach((col) => { col.width = 21; });
    }
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="pump-setup-template.xlsx"');
    res.send(Buffer.from(buffer));
  }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 4 * 1024 * 1024 } }))
  async importFile(
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Query('kind') kind: string | undefined,
    @Query('commit') commit: string | undefined,
    @StationId() stationId: string,
    @ReqCtx() ctx: Ctx,
  ) {
    if (!file?.buffer) throw new BadRequestException('Choose an Excel or CSV file');
    const name = file.originalname.toLowerCase();
    const workbook = new ExcelJS.Workbook();
    let sheets: SheetName[];
    try {
      if (name.endsWith('.xlsx')) {
        await workbook.xlsx.load(file.buffer as any);
        sheets = KINDS;
      } else if (name.endsWith('.csv')) {
        if (!kind || !KINDS.includes(kind as SheetName)) throw new BadRequestException('Choose the CSV data type');
        const ws = await workbook.csv.read(Readable.from(file.buffer));
        ws.name = kind;
        sheets = [kind as SheetName];
      } else throw new BadRequestException('Only .xlsx and .csv files are supported');
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException('Could not read this Excel/CSV file. Use the setup template or a valid CSV.');
    }

    const rows = {} as Record<SheetName, RowData[]>;
    const errors: string[] = [];
    for (const sheetName of KINDS) rows[sheetName] = [];
    for (const sheetName of sheets) {
      const sheet = workbook.getWorksheet(sheetName);
      if (!sheet) continue;
      const headers = HEADERS[sheetName];
      const actual = headers.map((_, i) => valueOf(sheet.getRow(1).getCell(i + 1).value));
      if (actual.every((s) => !s)) continue;
      if (actual.some((s, i) => s !== headers[i])) {
        errors.push(`${sheetName}: header columns must match the template`);
        continue;
      }
      sheet.eachRow((row, line) => {
        if (line === 1) return;
        const values = Object.fromEntries(headers.map((h, i) => [h, valueOf(row.getCell(i + 1).value)]));
        if (Object.values(values).some(Boolean)) rows[sheetName].push({ line, values });
      });
    }
    const [existingProducts, existingTanks, existingNozzles, existingEmployees, existingAccounts] = await Promise.all([
      this.prisma.product.findMany({ where: { stationId }, select: { name: true, category: true } }),
      this.prisma.tank.findMany({ where: { stationId }, select: { name: true, product: { select: { name: true } } } }),
      this.prisma.nozzle.findMany({ where: { stationId }, select: { unitNo: true } }),
      this.prisma.employee.findMany({ where: { stationId }, select: { name: true } }),
      this.prisma.account.findMany({ where: { stationId, type: { in: ['CUSTOMER', 'SUPPLIER'] }, deletedAt: null }, select: { name: true, type: true } }),
    ]);
    const lower = (s: string) => s.toLocaleLowerCase();
    const productNames = new Map(existingProducts.map((p) => [lower(p.name), p.category]));
    const tankNames = new Map(existingTanks.map((t) => [lower(t.name), lower(t.product.name)]));
    const nozzleNos = new Set(existingNozzles.map((n) => n.unitNo));
    const employeeNames = new Set(existingEmployees.map((e) => lower(e.name)));
    const accountNames = new Set(existingAccounts.map((a) => `${a.type}:${lower(a.name)}`));
    const check = (sheet: SheetName, row: RowData, fn: () => void) => {
      try { fn(); } catch (e) { errors.push(`${sheet} row ${row.line}: ${e instanceof Error ? e.message : 'Invalid row'}`); }
    };
    for (const row of rows.Products) check('Products', row, () => {
      const v = row.values;
      required(v.name, 'name');
      if (!['FUEL', 'LUBRICANT'].includes(v.category)) throw new Error('category must be FUEL or LUBRICANT');
      if (productNames.has(lower(v.name))) throw new Error(`product ${v.name} already exists`);
      decimal(v.reorderLevel, 'reorderLevel'); decimal(v.sellingRate, 'sellingRate'); decimal(v.purchaseRate, 'purchaseRate');
      productNames.set(lower(v.name), v.category as 'FUEL' | 'LUBRICANT');
    });
    for (const row of rows.Tanks) check('Tanks', row, () => {
      const v = row.values;
      required(v.name, 'name'); required(v.product, 'product');
      if (tankNames.has(lower(v.name))) throw new Error(`tank ${v.name} already exists`);
      if (productNames.get(lower(v.product)) !== 'FUEL') throw new Error(`fuel product ${v.product} not found`);
      if (Number(decimal(v.capacity, 'capacity', true)) <= 0) throw new Error('capacity must be positive');
      decimal(v.deadStock, 'deadStock');
      tankNames.set(lower(v.name), lower(v.product));
    });
    for (const row of rows.Nozzles) check('Nozzles', row, () => {
      const v = row.values;
      const no = Number(required(v.unitNo, 'unitNo'));
      if (!Number.isSafeInteger(no) || no <= 0) throw new Error('unitNo must be a positive integer');
      if (nozzleNos.has(no)) throw new Error(`unitNo ${no} already exists`);
      required(v.product, 'product'); required(v.tank, 'tank');
      if (tankNames.get(lower(v.tank)) !== lower(v.product)) throw new Error(`tank ${v.tank} does not hold ${v.product}`);
      decimal(v.currentMeter, 'currentMeter');
      nozzleNos.add(no);
    });
    for (const row of rows.Employees) check('Employees', row, () => {
      const v = row.values;
      required(v.name, 'name');
      if (employeeNames.has(lower(v.name))) throw new Error(`employee ${v.name} already exists`);
      employeeNames.add(lower(v.name));
    });
    for (const type of ['Customers', 'Suppliers'] as const) for (const row of rows[type]) check(type, row, () => {
      const v = row.values;
      required(v.name, 'name');
      const key = `${type === 'Customers' ? 'CUSTOMER' : 'SUPPLIER'}:${lower(v.name)}`;
      if (accountNames.has(key)) throw new Error(`${type.slice(0, -1).toLowerCase()} ${v.name} already exists`);
      if (type === 'Customers') decimal(v.creditLimit, 'creditLimit');
      accountNames.add(key);
    });
    const counts = Object.fromEntries(KINDS.map((name) => [name, rows[name].length]));
    if (KINDS.reduce((sum, name) => sum + rows[name].length, 0) > 1000) errors.push('Import up to 1000 rows per file');
    if (!KINDS.some((name) => rows[name].length)) errors.push('The file has no data rows');
    if (errors.length || commit !== 'true') return { preview: true, counts, errors };

    await this.prisma.$transaction(async (tx) => {
      const productIds = new Map((await tx.product.findMany({ where: { stationId }, select: { id: true, name: true } })).map((p) => [lower(p.name), p.id]));
      const tankIds = new Map((await tx.tank.findMany({ where: { stationId }, select: { id: true, name: true } })).map((t) => [lower(t.name), t.id]));
      for (const { values: v } of rows.Products) {
        const p = await tx.product.create({ data: {
          stationId, name: v.name, category: v.category as 'FUEL' | 'LUBRICANT', code: v.code || null,
          unit: v.unit || 'Ltr', brand: v.brand || null, packSize: v.packSize || null, barcode: v.barcode || null,
          reorderLevel: P(decimal(v.reorderLevel, 'reorderLevel')), sellingRate: P(decimal(v.sellingRate, 'sellingRate')),
          purchaseRate: P(decimal(v.purchaseRate, 'purchaseRate')),
        } });
        if (p.category === 'FUEL') await this.accounts.ensureFuelAccounts(tx, stationId, p);
        if (v.sellingRate || v.purchaseRate) await tx.rateHistory.create({ data: {
          stationId, productId: p.id, sellingRate: p.sellingRate, purchaseRate: p.purchaseRate,
          effectiveAt: new Date(), remarks: 'Setup import', createdById: ctx.user.id,
        } });
        await this.audit.log(tx, ctx, 'CREATE', 'Product', p.id, null, p);
        productIds.set(lower(p.name), p.id);
      }
      for (const { values: v } of rows.Tanks) {
        const t = await tx.tank.create({ data: {
          stationId, name: v.name, productId: productIds.get(lower(v.product))!, capacity: P(decimal(v.capacity, 'capacity')),
          deadStock: P(decimal(v.deadStock, 'deadStock')),
        } });
        await this.audit.log(tx, ctx, 'CREATE', 'Tank', t.id, null, t);
        tankIds.set(lower(t.name), t.id);
      }
      for (const { values: v } of rows.Nozzles) {
        const n = await tx.nozzle.create({ data: {
          stationId, unitNo: Number(v.unitNo), name: v.name || null, productId: productIds.get(lower(v.product))!,
          tankId: tankIds.get(lower(v.tank))!, currentMeter: P(decimal(v.currentMeter, 'currentMeter')),
        } });
        await this.audit.log(tx, ctx, 'CREATE', 'Nozzle', n.id, null, n);
      }
      const empParent = await this.accounts.sys(tx, stationId, SYS.GRP_EMPLOYEES);
      for (const { values: v } of rows.Employees) {
        const account = await tx.account.create({ data: {
          stationId, code: await this.accounts.nextCode(tx, stationId, empParent.id), name: v.name,
          nature: 'ASSET', type: 'EMPLOYEE', parentId: empParent.id, phone: v.phone || null, cnic: v.cnic || null,
        } });
        const e = await tx.employee.create({ data: {
          stationId, name: v.name, designation: v.designation || 'Nozzle Man', phone: v.phone || null,
          cnic: v.cnic || null, accountId: account.id,
        } });
        await this.audit.log(tx, ctx, 'CREATE', 'Employee', e.id, null, e);
      }
      for (const [sheet, key, type] of [['Customers', SYS.GRP_CUSTOMERS, 'CUSTOMER'], ['Suppliers', SYS.GRP_SUPPLIERS, 'SUPPLIER']] as const) {
        const parent = await this.accounts.sys(tx, stationId, key);
        for (const { values: v } of rows[sheet]) {
          const a = await tx.account.create({ data: {
            stationId, code: await this.accounts.nextCode(tx, stationId, parent.id), name: v.name, type,
            nature: parent.nature, parentId: parent.id, phone: v.phone || null, cnic: v.cnic || null,
            address: v.address || null, vehicleNumbers: sheet === 'Customers' ? v.vehicleNumbers.split(',').map((s) => s.trim()).filter(Boolean) : [],
            creditLimit: sheet === 'Customers' && v.creditLimit ? P(decimal(v.creditLimit, 'creditLimit')) : null,
          } });
          await this.audit.log(tx, ctx, 'CREATE', 'Account', a.id, null, a);
        }
      }
    }, { timeout: 120000, maxWait: 10000 });
    return { preview: false, counts, errors: [] };
  }
}

@Module({ controllers: [SetupController] })
export class SetupModule {}
