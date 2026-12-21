import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { PostingService } from '../../core/posting.service';
import { InventoryService } from '../../core/inventory.service';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { ZodPipe, zDate, zDecNonNeg, zId } from '../../common/zod.pipe';
import { D, Decimal, liters, money, P } from '../../common/decimal';
import { toDateOnly, ymd } from '../../common/dates';
import { interpolateDip } from '../tanks/dip.util';

const dipSchema = z.object({
  tankId: zId,
  businessDate: zDate.optional(),
  shiftId: zId.optional().nullable(),
  dipMm: zDecNonNeg,
});

const SRC = 'TankDip';

@ApiTags('tankDip')
@Controller('tank-dips')
export class TankDipsController {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private posting: PostingService,
    private inventory: InventoryService,
    private accounts: AccountsSetupService,
  ) {}

  @Perm('tankDip', 'view')
  @Get()
  async list(
    @StationId() stationId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('tankId') tankId?: string,
    @Query('shiftId') shiftId?: string,
    @Query('includeDeleted') includeDeleted?: string,
  ) {
    const where: Prisma.TankDipWhereInput = { stationId };
    if (from || to) where.businessDate = { ...(from ? { gte: toDateOnly(from) } : {}), ...(to ? { lte: toDateOnly(to) } : {}) };
    if (tankId) where.tankId = tankId;
    if (shiftId) where.shiftId = shiftId;
    if (includeDeleted !== 'true') where.status = 'POSTED';
    const rows = await this.prisma.tankDip.findMany({
      where,
      include: { tank: { select: { id: true, name: true, product: { select: { id: true, name: true } } } }, shift: { select: { id: true, docNo: true, businessDate: true, template: { select: { name: true } } } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => ({ ...r, businessDate: ymd(r.businessDate), shift: r.shift ? { ...r.shift, businessDate: ymd(r.shift.businessDate) } : null }));
  }

  /**
   * Record a dip: mm → liters via the calibration chart; variance vs book stock.
   * With station.postDipVariance the variance is booked to stock (DIP_ADJUSTMENT) and posted (TANK_DIP).
   */
  @Perm('tankDip', 'add')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(dipSchema)) b: z.infer<typeof dipSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const tank = await tx.tank.findFirst({ where: { id: b.tankId, stationId }, include: { product: true } });
      if (!tank) throw new BadRequestException('Tank not found');
      let businessDate = b.businessDate ? toDateOnly(b.businessDate) : null;
      if (b.shiftId) {
        const shift = await tx.shift.findFirst({ where: { id: b.shiftId, stationId } });
        if (!shift) throw new BadRequestException('Shift not found');
        if (shift.status !== 'OPEN') throw new BadRequestException('Dips can only be recorded against an OPEN shift');
        if (businessDate && businessDate.getTime() !== shift.businessDate.getTime()) throw new BadRequestException('Business date does not match the shift');
        businessDate = shift.businessDate;
      }
      if (!businessDate) throw new BadRequestException('businessDate is required');
      const dc = await tx.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } });
      if (dc?.closed && ctx.user.role !== 'ADMIN') throw new ForbiddenException(`Date ${ymd(businessDate)} is closed`);

      const calibration = await tx.tankCalibration.findMany({ where: { tankId: tank.id } });
      if (!calibration.length) throw new BadRequestException(`Tank ${tank.name} has no calibration chart`);
      const station = await tx.station.findUniqueOrThrow({ where: { id: stationId } });

      const dipLiters = interpolateDip(calibration, b.dipMm);
      const bookStock = liters(tank.stockQty);
      const varianceL = liters(dipLiters.minus(bookStock));
      const variancePct = bookStock.isZero()
        ? varianceL.isZero() ? new Decimal(0) : new Decimal(100).times(varianceL.isNegative() ? -1 : 1)
        : varianceL.div(bookStock).times(100).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
      const flagged = variancePct.abs().gt(D(station.dipTolerancePct));

      let dip = await tx.tankDip.create({
        data: {
          stationId, tankId: tank.id, shiftId: b.shiftId ?? null, businessDate, dipMm: P(D(b.dipMm).toDecimalPlaces(1)), dipLiters: P(dipLiters),
          bookStock: P(bookStock), varianceL: P(varianceL), variancePct: P(variancePct), flagged, createdById: ctx.user.id,
        },
      });
      if (station.postDipVariance && !varianceL.isZero()) {
        const { value } = await this.inventory.adjust(tx, {
          stationId, productId: tank.productId, tankId: tank.id, qty: varianceL, businessDate, type: 'DIP_ADJUSTMENT', sourceType: SRC, sourceId: dip.id,
        });
        const amt = money(value).abs();
        if (!amt.isZero()) {
          const inv = await this.accounts.fuelInventoryId(tx, stationId, tank.productId);
          const sgl = await this.accounts.sysId(tx, stationId, SYS.STOCK_GAIN_LOSS);
          const gain = varianceL.isPositive();
          const narration = `Dip ${gain ? 'gain' : 'loss'} ${tank.name} ${varianceL.toFixed(3)} L`;
          const j = await this.posting.post(tx, {
            stationId, voucherType: 'TANK_DIP', businessDate, narration, sourceType: SRC, sourceId: dip.id, userId: ctx.user.id, userRole: ctx.user.role,
            lines: gain
              ? [{ accountId: inv, debit: amt, narration }, { accountId: sgl, credit: amt, narration }]
              : [{ accountId: sgl, debit: amt, narration }, { accountId: inv, credit: amt, narration }],
          });
          dip = await tx.tankDip.update({ where: { id: dip.id }, data: { journalId: j.id } });
        }
      }
      await this.audit.log(tx, ctx, 'CREATE', 'TankDip', dip.id, null, dip);
      return { ...dip, businessDate: ymd(dip.businessDate), tank: { id: tank.id, name: tank.name, product: tank.product.name } };
    });
  }

  @Perm('tankDip', 'delete')
  @Delete(':id')
  remove(@StationId() stationId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx, @Query('reason') reason?: string) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.tankDip.findFirst({ where: { id, stationId }, include: { shift: true } });
      if (!before) throw new NotFoundException('Tank dip not found');
      if (before.status === 'DELETED') throw new BadRequestException('Tank dip is already deleted');
      if (before.shift && before.shift.status !== 'OPEN') throw new BadRequestException('The shift of this dip is closed; reopen it first');
      const opts = { userId: ctx.user.id, userRole: ctx.user.role, narration: `Tank dip deleted${reason ? `: ${reason}` : ''}` };
      await this.posting.reverseSource(tx, SRC, id, opts);
      await this.inventory.reverseSource(tx, SRC, id);
      const after = await tx.tankDip.update({ where: { id }, data: { status: 'DELETED' } });
      await this.audit.log(tx, ctx, 'DELETE', 'TankDip', id, before, { ...after, reason: reason ?? null });
      return { id, deleted: true };
    });
  }
}

@Module({ controllers: [TankDipsController] })
export class TankDipsModule {}
