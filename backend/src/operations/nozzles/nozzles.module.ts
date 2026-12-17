import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { ZodPipe, zDecNonNeg, zId, zOptStr } from '../../common/zod.pipe';
import { liters, P } from '../../common/decimal';

const nozzleSchema = z.object({
  unitNo: z.number().int().min(1),
  name: zOptStr,
  productId: zId,
  tankId: zId,
  currentMeter: zDecNonNeg.optional(),
  active: z.boolean().default(true),
});
const meterUpdateSchema = z.object({ newMeter: zDecNonNeg, reason: z.string().trim().min(3, 'a reason is required') });

@ApiTags('masters')
@Controller('nozzles')
export class NozzlesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async nozzle(db: Tx | PrismaService, stationId: string, id: string) {
    const n = await db.nozzle.findFirst({ where: { id, stationId } });
    if (!n) throw new NotFoundException('Nozzle not found');
    return n;
  }

  private async checkLinks(tx: Tx, stationId: string, productId: string, tankId: string) {
    const product = await tx.product.findFirst({ where: { id: productId, stationId } });
    if (!product) throw new BadRequestException('Product not found');
    if (product.category !== 'FUEL') throw new BadRequestException('A nozzle must dispense a fuel product');
    const tank = await tx.tank.findFirst({ where: { id: tankId, stationId } });
    if (!tank) throw new BadRequestException('Tank not found');
    if (tank.productId !== productId) throw new BadRequestException(`Tank ${tank.name} holds a different product`);
  }

  private inOpenShift(tx: Tx | PrismaService, nozzleId: string) {
    return tx.nozzleReading.findFirst({ where: { nozzleId, shift: { status: 'OPEN' } }, orderBy: { segmentNo: 'desc' }, include: { shift: true } });
  }

  @Perm('masters', 'view')
  @Get()
  list(@StationId() stationId: string) {
    return this.prisma.nozzle.findMany({
      where: { stationId },
      include: { product: { select: { id: true, name: true, sellingRate: true } }, tank: { select: { id: true, name: true } } },
      orderBy: { unitNo: 'asc' },
    });
  }

  @Perm('masters', 'add')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(nozzleSchema)) b: z.infer<typeof nozzleSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      await this.checkLinks(tx, stationId, b.productId, b.tankId);
      const n = await tx.nozzle.create({
        data: { stationId, unitNo: b.unitNo, name: b.name, productId: b.productId, tankId: b.tankId, currentMeter: P(liters(b.currentMeter)), active: b.active },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'Nozzle', n.id, null, n);
      return n;
    });
  }

  /** Meter is not editable here: use POST /nozzles/:id/meter-update (audited, with a reason). */
  @Perm('masters', 'edit')
  @Put(':id')
  update(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(nozzleSchema)) b: z.infer<typeof nozzleSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.nozzle(tx, stationId, id);
      await this.checkLinks(tx, stationId, b.productId, b.tankId);
      if ((b.productId !== before.productId || b.tankId !== before.tankId || !b.active) && (await this.inOpenShift(tx, id))) {
        throw new BadRequestException('This nozzle is in an open shift: close the shift before changing its product, tank or status');
      }
      const after = await tx.nozzle.update({ where: { id }, data: { unitNo: b.unitNo, name: b.name, productId: b.productId, tankId: b.tankId, active: b.active } });
      await this.audit.log(tx, ctx, 'UPDATE', 'Nozzle', id, before, after);
      return after;
    });
  }

  @Perm('masters', 'delete')
  @Delete(':id')
  remove(@StationId() stationId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.nozzle(tx, stationId, id);
      if (await this.inOpenShift(tx, id)) throw new BadRequestException('This nozzle is in an open shift');
      const used = (await tx.nozzleReading.count({ where: { nozzleId: id } })) + (await tx.meterAdjustment.count({ where: { nozzleId: id } }));
      if (used) {
        const after = await tx.nozzle.update({ where: { id }, data: { active: false } });
        await this.audit.log(tx, ctx, 'UPDATE', 'Nozzle', id, before, after);
        return { id, deleted: false, deactivated: true };
      }
      await tx.nozzle.delete({ where: { id } });
      await this.audit.log(tx, ctx, 'DELETE', 'Nozzle', id, before, null);
      return { id, deleted: true, deactivated: false };
    });
  }

  @Perm('masters', 'view')
  @Get(':id/adjustments')
  async adjustments(@StationId() stationId: string, @Param('id') id: string) {
    await this.nozzle(this.prisma, stationId, id);
    return this.prisma.meterAdjustment.findMany({ where: { nozzleId: id }, orderBy: { createdAt: 'desc' } });
  }

  /**
   * Meter reset / rollover / repair. If the nozzle is in an OPEN shift and its current segment has no closing meter yet,
   * that segment's opening meter moves to the new meter so the shift's sales are not distorted.
   */
  @Perm('masters', 'edit')
  @Post(':id/meter-update')
  meterUpdate(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(meterUpdateSchema)) b: z.infer<typeof meterUpdateSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.nozzle(tx, stationId, id);
      const newMeter = liters(b.newMeter);
      const adj = await tx.meterAdjustment.create({
        data: { stationId, nozzleId: id, oldMeter: before.currentMeter, newMeter: P(newMeter), reason: b.reason, createdById: ctx.user.id },
      });
      const after = await tx.nozzle.update({ where: { id }, data: { currentMeter: P(newMeter) } });
      const seg = await this.inOpenShift(tx, id);
      let shiftSegmentUpdated = false;
      if (seg && seg.closingMeter == null) {
        await tx.nozzleReading.update({ where: { id: seg.id }, data: { openingMeter: P(newMeter), salesLiters: P(0), amount: P(0), testLiters: P(0) } });
        shiftSegmentUpdated = true;
      }
      await this.audit.log(tx, ctx, 'UPDATE', 'Nozzle', id, { currentMeter: before.currentMeter }, {
        action: 'METER_UPDATE',
        currentMeter: after.currentMeter, reason: b.reason, adjustmentId: adj.id, openShiftId: seg?.shiftId ?? null, shiftSegmentUpdated,
      });
      return { ...after, adjustment: adj, shiftSegmentUpdated };
    });
  }
}

@Module({ controllers: [NozzlesController] })
export class NozzlesModule {}
