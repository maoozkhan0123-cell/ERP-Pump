import {
  BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { ZodPipe, zDec, zDecNonNeg, zDecPos, zId } from '../../common/zod.pipe';
import { D, liters, P } from '../../common/decimal';
import { CalibrationRow, interpolateDip, normaliseCalibration } from './dip.util';

const tankSchema = z.object({
  name: z.string().trim().min(1),
  productId: zId,
  capacity: zDecPos,
  deadStock: zDecNonNeg.optional(),
  active: z.boolean().default(true),
});
const calibrationSchema = z.object({ rows: z.array(z.object({ mm: zDecNonNeg, liters: zDecNonNeg })).min(2, 'a calibration chart needs at least 2 rows') });

interface UploadedCalibrationFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.result !== undefined) return String(o.result);
    if (o.text !== undefined) return String(o.text);
    if (o.richText) return o.richText.map((r) => r.text).join('');
  }
  return String(v).trim();
};
const isNum = (s: string) => /^-?\d+(\.\d+)?$/.test(s.trim());

/** Turn a 2-D table (first row optionally a header with mm / liters) into calibration rows. */
export function tableToCalibration(table: string[][]): CalibrationRow[] {
  const rows = table.map((r) => r.map((c) => (c ?? '').trim())).filter((r) => r.some((c) => c !== ''));
  if (!rows.length) throw new BadRequestException('The file is empty');
  let mmCol = 0;
  let lCol = 1;
  let start = 0;
  const head = rows[0].map((c) => c.toLowerCase());
  if (!head.some(isNum)) {
    const m = head.findIndex((h) => h === 'mm' || h.includes('mm') || h.includes('dip'));
    const l = head.findIndex((h) => /lit|ltr|volume|qty/.test(h));
    if (m < 0 || l < 0) throw new BadRequestException('Header must contain "mm" and "liters" columns');
    mmCol = m;
    lCol = l;
    start = 1;
  }
  const out: CalibrationRow[] = [];
  for (let i = start; i < rows.length; i++) {
    const mm = (rows[i][mmCol] ?? '').replace(/,/g, '');
    const l = (rows[i][lCol] ?? '').replace(/,/g, '');
    if (!isNum(mm) || !isNum(l)) throw new BadRequestException(`Row ${i + 1}: mm and liters must be numbers`);
    out.push({ mm, liters: l });
  }
  return out;
}

@ApiTags('masters')
@Controller('tanks')
export class TanksController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async tank(db: Tx | PrismaService, stationId: string, id: string) {
    const t = await db.tank.findFirst({ where: { id, stationId } });
    if (!t) throw new NotFoundException('Tank not found');
    return t;
  }

  private async fuelProduct(tx: Tx, stationId: string, productId: string) {
    const p = await tx.product.findFirst({ where: { id: productId, stationId } });
    if (!p) throw new BadRequestException('Product not found');
    if (p.category !== 'FUEL') throw new BadRequestException('A tank must hold a fuel product');
    return p;
  }

  @Perm('masters', 'view')
  @Get()
  async list(@StationId() stationId: string) {
    const tanks = await this.prisma.tank.findMany({
      where: { stationId },
      include: { product: { select: { id: true, name: true, avgCost: true } }, _count: { select: { calibration: true } } },
      orderBy: { name: 'asc' },
    });
    return tanks.map((t) => ({
      ...t,
      calibrationRows: t._count.calibration,
      fillPct: D(t.capacity).isZero() ? '0.00' : D(t.stockQty).div(D(t.capacity)).times(100).toDecimalPlaces(2).toFixed(2),
    }));
  }

  @Perm('masters', 'add')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(tankSchema)) b: z.infer<typeof tankSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      await this.fuelProduct(tx, stationId, b.productId);
      const t = await tx.tank.create({
        data: { stationId, name: b.name, productId: b.productId, capacity: P(liters(b.capacity)), deadStock: P(liters(b.deadStock)), active: b.active },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'Tank', t.id, null, t);
      return t;
    });
  }

  @Perm('masters', 'edit')
  @Put(':id')
  update(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(tankSchema)) b: z.infer<typeof tankSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.tank(tx, stationId, id);
      if (b.productId !== before.productId) {
        await this.fuelProduct(tx, stationId, b.productId);
        const used = (await tx.stockMovement.count({ where: { tankId: id } })) + (await tx.nozzle.count({ where: { tankId: id } }));
        if (used || !D(before.stockQty).isZero()) throw new BadRequestException('The product of a tank with stock, movements or nozzles cannot be changed');
      }
      const after = await tx.tank.update({
        where: { id },
        data: { name: b.name, productId: b.productId, capacity: P(liters(b.capacity)), deadStock: P(liters(b.deadStock)), active: b.active },
      });
      await this.audit.log(tx, ctx, 'UPDATE', 'Tank', id, before, after);
      return after;
    });
  }

  @Perm('masters', 'delete')
  @Delete(':id')
  remove(@StationId() stationId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.tank(tx, stationId, id);
      const used =
        (await tx.nozzle.count({ where: { tankId: id } })) +
        (await tx.tankDip.count({ where: { tankId: id } })) +
        (await tx.stockMovement.count({ where: { tankId: id } })) +
        (await tx.purchaseLine.count({ where: { tankId: id } })) +
        (await tx.directSale.count({ where: { tankId: id } }));
      if (used || !D(before.stockQty).isZero()) {
        const after = await tx.tank.update({ where: { id }, data: { active: false } });
        await this.audit.log(tx, ctx, 'UPDATE', 'Tank', id, before, after);
        return { id, deleted: false, deactivated: true };
      }
      await tx.tank.delete({ where: { id } });
      await this.audit.log(tx, ctx, 'DELETE', 'Tank', id, before, null);
      return { id, deleted: true, deactivated: false };
    });
  }

  @Perm('masters', 'view')
  @Get(':id/calibration')
  async calibration(@StationId() stationId: string, @Param('id') id: string) {
    await this.tank(this.prisma, stationId, id);
    return this.prisma.tankCalibration.findMany({ where: { tankId: id }, orderBy: { mm: 'asc' }, select: { mm: true, liters: true } });
  }

  private async replaceCalibration(stationId: string, id: string, rows: CalibrationRow[], ctx: Ctx, source: string) {
    let norm: ReturnType<typeof normaliseCalibration>;
    try {
      norm = normaliseCalibration(rows);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (norm.length < 2) throw new BadRequestException('A calibration chart needs at least 2 rows');
    return this.prisma.tx(async (tx) => {
      const tank = await this.tank(tx, stationId, id);
      const before = await tx.tankCalibration.findMany({ where: { tankId: id }, orderBy: { mm: 'asc' }, select: { mm: true, liters: true } });
      await tx.tankCalibration.deleteMany({ where: { tankId: id } });
      await tx.tankCalibration.createMany({ data: norm.map((r) => ({ tankId: id, mm: P(r.mm), liters: P(r.liters) })) });
      await this.audit.log(tx, ctx, 'UPDATE', 'TankCalibration', id, { tank: tank.name, rows: before }, { tank: tank.name, source, rows: norm.map((r) => ({ mm: r.mm.toString(), liters: r.liters.toFixed(3) })) });
      return { tankId: id, rows: norm.length };
    });
  }

  @Perm('masters', 'edit')
  @Put(':id/calibration')
  putCalibration(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(calibrationSchema)) b: z.infer<typeof calibrationSchema>, @ReqCtx() ctx: Ctx) {
    return this.replaceCalibration(stationId, id, b.rows, ctx, 'manual');
  }

  @Perm('masters', 'edit')
  @Post(':id/calibration/import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 4 * 1024 * 1024 } }))
  async importCalibration(@StationId() stationId: string, @Param('id') id: string, @UploadedFile() file: UploadedCalibrationFile | undefined, @ReqCtx() ctx: Ctx) {
    if (!file?.buffer?.length) throw new BadRequestException('Upload a CSV or XLSX file in the "file" field');
    const name = (file.originalname || '').toLowerCase();
    let table: string[][];
    if (name.endsWith('.xlsx') || /spreadsheetml/.test(file.mimetype)) {
      const wb = new ExcelJS.Workbook();
      try {
        await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
      } catch {
        throw new BadRequestException('Could not read the XLSX file');
      }
      const ws = wb.worksheets[0];
      if (!ws) throw new BadRequestException('The workbook has no sheets');
      table = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          vals[col - 1] = cellText(cell.value);
        });
        table.push(Array.from(vals, (v) => v ?? ''));
      });
    } else {
      const text = file.buffer.toString('utf8').replace(/^﻿/, '');
      table = text.split(/\r?\n/).map((line) => line.split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, '')));
    }
    return this.replaceCalibration(stationId, id, tableToCalibration(table), ctx, `import:${file.originalname}`);
  }

  @Perm('masters', 'view')
  @Get(':id/convert')
  async convert(@StationId() stationId: string, @Param('id') id: string, @Query('mm', new ZodPipe(zDec)) mm: string) {
    await this.tank(this.prisma, stationId, id);
    const rows = await this.prisma.tankCalibration.findMany({ where: { tankId: id } });
    if (!rows.length) throw new BadRequestException('Tank has no calibration chart');
    return { mm, liters: interpolateDip(rows, mm).toFixed(3) };
  }
}

@Module({ controllers: [TanksController] })
export class TanksModule {}
