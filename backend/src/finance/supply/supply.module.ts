import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SupplyDelivery, SupplyLot } from '@prisma/client';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { D, Decimal, liters, money, P, sum } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { assertFound, assertPosted, docListWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts, reverseDocument } from '../common/doc.helpers';

const LOT = 'SupplyLot';
const DELIVERY = 'SupplyDelivery';

export const lotSchema = z.object({
  lotNo: z.string().trim().min(1),
  supplierId: z.string().uuid(),
  productId: z.string().uuid(),
  qty: zDecPos,
  rate: zDecPos,
  freight: zDecNonNeg.optional().default('0'),
  otherExpense: zDecNonNeg.optional().default('0'),
  vehicleNo: zOptStr,
  businessDate: zDate,
  remarks: zOptStr,
});
export type LotBody = z.infer<typeof lotSchema>;

export const deliverySchema = z.object({
  lotId: z.string().uuid(),
  customerId: z.string().uuid(),
  qty: zDecPos,
  rate: zDecPos,
  freight: zDecNonNeg.optional().default('0'),
  vehicleNo: zOptStr,
  businessDate: zDate,
  remarks: zOptStr,
});
export type DeliveryBody = z.infer<typeof deliverySchema>;

/** Landed cost of a lot = purchase amount + freight + other expenses. */
const lotCost = (lot: Pick<SupplyLot, 'amount' | 'freight' | 'otherExpense'>) => D(lot.amount).plus(D(lot.freight)).plus(D(lot.otherExpense));
/** Cost of `qty` liters delivered out of a lot, at the lot's landed cost per liter. */
const deliveryCost = (lot: Pick<SupplyLot, 'amount' | 'freight' | 'otherExpense' | 'qty'>, qty: Decimal) => money(lotCost(lot).times(qty).div(D(lot.qty)));

@Injectable()
export class SupplyService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  // ───────────── lots ─────────────

  async listLots(stationId: string, q: ListQuery) {
    const s = q.search;
    const lots = await this.prisma.supplyLot.findMany({
      where: { ...docListWhere(stationId, q), ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { lotNo: { contains: s, mode: 'insensitive' } }, { vehicleNo: { contains: s, mode: 'insensitive' } }] } : {}) },
      include: { deliveries: { where: { status: 'POSTED' }, select: { qty: true } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
    return lots.map(({ deliveries, ...l }) => {
      const delivered = sum(deliveries.map((d) => d.qty));
      return { ...l, deliveredQty: delivered.toFixed(3), remainingQty: D(l.qty).minus(delivered).toFixed(3) };
    });
  }

  async getLot(stationId: string, id: string, db: Tx = this.prisma) {
    const lot = assertFound(await db.supplyLot.findFirst({ where: { id, stationId }, include: { deliveries: { orderBy: { businessDate: 'asc' } } } }), 'Supply lot');
    const delivered = sum(lot.deliveries.filter((d) => d.status === 'POSTED').map((d) => d.qty));
    return { ...lot, deliveredQty: delivered.toFixed(3), remainingQty: D(lot.qty).minus(delivered).toFixed(3), journal: await journalWithLines(db, lot.journalId) };
  }

  private async lotData(tx: Tx, stationId: string, b: LotBody) {
    await ledger(tx, stationId, b.supplierId, 'Supplier');
    if (!(await tx.product.findFirst({ where: { id: b.productId, stationId } }))) throw new BadRequestException('Product not found');
    const qty = liters(b.qty);
    return {
      lotNo: b.lotNo, supplierId: b.supplierId, productId: b.productId, qty: P(qty), rate: P(b.rate), amount: P(money(qty.times(D(b.rate)))),
      freight: P(money(b.freight)), otherExpense: P(money(b.otherExpense)), vehicleNo: b.vehicleNo, businessDate: toDateOnly(b.businessDate), remarks: b.remarks,
    };
  }

  /** Dr Supply Stock (landed cost) / Cr Supplier (amount) / Cr Cash (freight + other expenses). */
  private async postLot(tx: Tx, stationId: string, lot: SupplyLot, ctx: Ctx) {
    const expenses = D(lot.freight).plus(D(lot.otherExpense));
    return this.posting.post(tx, {
      stationId, voucherType: 'SUPPLY_IN', businessDate: lot.businessDate, sourceType: LOT, sourceId: lot.id, ...postOpts(ctx),
      narration: `Supply in lot ${lot.lotNo}: ${D(lot.qty).toFixed(3)} L @ ${D(lot.rate).toFixed(2)}${lot.vehicleNo ? ` (${lot.vehicleNo})` : ''}`,
      lines: [
        { accountId: await this.setup.sysId(tx, stationId, SYS.SUPPLY_STOCK), debit: lotCost(lot) },
        { accountId: lot.supplierId, credit: lot.amount },
        { accountId: await this.setup.sysId(tx, stationId, SYS.CASH_IN_HAND), credit: expenses, narration: 'Lot freight / other expenses' },
      ],
    });
  }

  private async deliveredQty(tx: Tx, lotId: string, excludeDeliveryId?: string) {
    const agg = await tx.supplyDelivery.aggregate({ where: { lotId, status: 'POSTED', ...(excludeDeliveryId ? { id: { not: excludeDeliveryId } } : {}) }, _sum: { qty: true } });
    return D(agg._sum.qty);
  }

  createLot(stationId: string, b: LotBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const data = await this.lotData(tx, stationId, b);
      const lot = await tx.supplyLot.create({ data: { stationId, docNo: '', createdById: ctx.user.id, ...data } });
      const j = await this.postLot(tx, stationId, lot, ctx);
      await tx.supplyLot.update({ where: { id: lot.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      const after = await this.getLot(stationId, lot.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', LOT, lot.id, null, after);
      return after;
    });
  }

  /** Editing a lot reposts it and re-costs every posted delivery from it. */
  updateLot(stationId: string, id: string, b: LotBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.getLot(stationId, id, tx);
      assertPosted(before, 'Supply lot');
      const delivered = await this.deliveredQty(tx, id);
      if (liters(b.qty).lt(delivered)) throw new BadRequestException(`Lot quantity cannot be less than the delivered ${delivered.toFixed(3)} L`);
      if (b.productId !== before.productId && delivered.gt(0)) throw new BadRequestException('Product cannot be changed after deliveries');
      await reverseDocument(tx, this.posting, this.inventory, LOT, id, ctx, `Edit of ${before.docNo}`);
      const data = await this.lotData(tx, stationId, b);
      const lot = await tx.supplyLot.update({ where: { id }, data: { ...data, closed: liters(b.qty).equals(delivered) } });
      const j = await this.postLot(tx, stationId, lot, ctx);
      await tx.supplyLot.update({ where: { id }, data: { journalId: j.id } });
      for (const d of before.deliveries.filter((x) => x.status === 'POSTED')) {
        await reverseDocument(tx, this.posting, this.inventory, DELIVERY, d.id, ctx, `Re-cost after edit of lot ${lot.lotNo}`);
        const dj = await this.postDelivery(tx, stationId, lot, d, ctx);
        await tx.supplyDelivery.update({ where: { id: d.id }, data: { journalId: dj.id } });
      }
      const after = await this.getLot(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', LOT, id, before, after);
      return after;
    });
  }

  removeLot(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.getLot(stationId, id, tx);
      assertPosted(before, 'Supply lot');
      if (before.deliveries.some((d) => d.status === 'POSTED')) throw new BadRequestException('Delete the deliveries of this lot first');
      await reverseDocument(tx, this.posting, this.inventory, LOT, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.supplyLot.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', LOT, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }

  /** Lot profit = sales − purchase cost of delivered qty − freight (lot + deliveries) − other expenses. */
  async lotProfit(stationId: string, id: string) {
    const lot = await this.getLot(stationId, id);
    const dels = lot.deliveries.filter((d) => d.status === 'POSTED');
    const deliveredQty = sum(dels.map((d) => d.qty));
    const sales = sum(dels.map((d) => d.amount));
    const purchaseCost = money(deliveredQty.times(D(lot.rate)));
    const lotFreight = D(lot.freight);
    const deliveryFreight = sum(dels.map((d) => d.freight));
    const other = D(lot.otherExpense);
    const profit = sales.minus(purchaseCost).minus(lotFreight).minus(deliveryFreight).minus(other);
    return {
      lotId: lot.id, lotNo: lot.lotNo, docNo: lot.docNo, qty: D(lot.qty).toFixed(3), deliveredQty: deliveredQty.toFixed(3), remainingQty: D(lot.qty).minus(deliveredQty).toFixed(3),
      purchaseRate: D(lot.rate).toFixed(2), sales: sales.toFixed(2), purchaseCost: purchaseCost.toFixed(2), lotFreight: lotFreight.toFixed(2),
      deliveryFreight: deliveryFreight.toFixed(2), freight: lotFreight.plus(deliveryFreight).toFixed(2), otherExpense: other.toFixed(2), profit: profit.toFixed(2),
      deliveries: dels.map((d) => ({ id: d.id, docNo: d.docNo, businessDate: d.businessDate, customerId: d.customerId, qty: d.qty, rate: d.rate, amount: d.amount, freight: d.freight })),
    };
  }

  // ───────────── deliveries ─────────────

  listDeliveries(stationId: string, q: ListQuery & { lotId?: string }) {
    const s = q.search;
    return this.prisma.supplyDelivery.findMany({
      where: {
        ...docListWhere(stationId, q), ...(q.lotId ? { lotId: q.lotId } : {}),
        ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { vehicleNo: { contains: s, mode: 'insensitive' } }, { lot: { lotNo: { contains: s, mode: 'insensitive' } } }] } : {}),
      },
      include: { lot: { select: { id: true, lotNo: true, productId: true } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getDelivery(stationId: string, id: string, db: Tx = this.prisma) {
    const d = assertFound(await db.supplyDelivery.findFirst({ where: { id, stationId }, include: { lot: { select: { id: true, lotNo: true, productId: true, docNo: true } } } }), 'Supply delivery');
    return { ...d, journal: await journalWithLines(db, d.journalId) };
  }

  /** Dr Customer / Cr Supply Sales; Dr Supply Cost / Cr Supply Stock (landed cost); Dr Freight / Cr Cash. */
  private async postDelivery(tx: Tx, stationId: string, lot: SupplyLot, d: Pick<SupplyDelivery, 'id' | 'customerId' | 'qty' | 'amount' | 'freight' | 'businessDate' | 'vehicleNo'>, ctx: Ctx) {
    const qty = D(d.qty);
    const cost = deliveryCost(lot, qty);
    const [sales, costAcc, stock, freightAcc, cash] = await Promise.all([
      this.setup.sysId(tx, stationId, SYS.SUPPLY_SALES), this.setup.sysId(tx, stationId, SYS.SUPPLY_COST), this.setup.sysId(tx, stationId, SYS.SUPPLY_STOCK),
      this.setup.sysId(tx, stationId, SYS.FREIGHT_EXPENSE), this.setup.sysId(tx, stationId, SYS.CASH_IN_HAND),
    ]);
    return this.posting.post(tx, {
      stationId, voucherType: 'SUPPLY_OUT', businessDate: d.businessDate, sourceType: DELIVERY, sourceId: d.id, ...postOpts(ctx),
      narration: `Supply out lot ${lot.lotNo}: ${qty.toFixed(3)} L${d.vehicleNo ? ` (${d.vehicleNo})` : ''}`,
      lines: [
        { accountId: d.customerId, debit: d.amount },
        { accountId: sales, credit: d.amount },
        { accountId: costAcc, debit: cost, narration: `Cost from lot ${lot.lotNo}` },
        { accountId: stock, credit: cost, narration: `Cost from lot ${lot.lotNo}` },
        { accountId: freightAcc, debit: d.freight, narration: 'Delivery freight' },
        { accountId: cash, credit: d.freight, narration: 'Delivery freight' },
      ],
    });
  }

  private async deliveryData(tx: Tx, stationId: string, b: DeliveryBody, selfId?: string) {
    const lot = await tx.supplyLot.findFirst({ where: { id: b.lotId, stationId } });
    if (!lot || lot.status !== 'POSTED') throw new BadRequestException('Supply lot not found');
    await ledger(tx, stationId, b.customerId, 'Customer');
    const qty = liters(b.qty);
    const delivered = await this.deliveredQty(tx, lot.id, selfId);
    const remaining = D(lot.qty).minus(delivered);
    if (qty.gt(remaining)) throw new BadRequestException(`Only ${remaining.toFixed(3)} L remain in lot ${lot.lotNo}`);
    return {
      lot, closeLot: qty.equals(remaining),
      data: {
        lotId: lot.id, customerId: b.customerId, qty: P(qty), rate: P(b.rate), amount: P(money(qty.times(D(b.rate)))), freight: P(money(b.freight)),
        vehicleNo: b.vehicleNo, businessDate: toDateOnly(b.businessDate), remarks: b.remarks,
      },
    };
  }

  private async refreshLotClosed(tx: Tx, lotId: string) {
    const lot = await tx.supplyLot.findUniqueOrThrow({ where: { id: lotId } });
    await tx.supplyLot.update({ where: { id: lotId }, data: { closed: (await this.deliveredQty(tx, lotId)).gte(D(lot.qty)) } });
  }

  createDelivery(stationId: string, b: DeliveryBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const { lot, data } = await this.deliveryData(tx, stationId, b);
      const d = await tx.supplyDelivery.create({ data: { stationId, docNo: '', createdById: ctx.user.id, ...data } });
      const j = await this.postDelivery(tx, stationId, lot, d, ctx);
      await tx.supplyDelivery.update({ where: { id: d.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      await this.refreshLotClosed(tx, lot.id);
      const after = await this.getDelivery(stationId, d.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', DELIVERY, d.id, null, after);
      return after;
    });
  }

  updateDelivery(stationId: string, id: string, b: DeliveryBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.getDelivery(stationId, id, tx);
      assertPosted(before, 'Supply delivery');
      await reverseDocument(tx, this.posting, this.inventory, DELIVERY, id, ctx, `Edit of ${before.docNo}`);
      const { lot, data } = await this.deliveryData(tx, stationId, b, id);
      const d = await tx.supplyDelivery.update({ where: { id }, data });
      const j = await this.postDelivery(tx, stationId, lot, d, ctx);
      await tx.supplyDelivery.update({ where: { id }, data: { journalId: j.id } });
      await this.refreshLotClosed(tx, lot.id);
      if (before.lotId !== lot.id) await this.refreshLotClosed(tx, before.lotId);
      const after = await this.getDelivery(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', DELIVERY, id, before, after);
      return after;
    });
  }

  removeDelivery(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.getDelivery(stationId, id, tx);
      assertPosted(before, 'Supply delivery');
      await reverseDocument(tx, this.posting, this.inventory, DELIVERY, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.supplyDelivery.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.refreshLotClosed(tx, before.lotId);
      await this.audit.log(tx, ctx, 'DELETE', DELIVERY, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('supply')
@Controller('supply')
export class SupplyController {
  constructor(private svc: SupplyService) {}

  @Perm('supply', 'view')
  @Get('lots')
  listLots(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.listLots(st, q);
  }

  @Perm('supply', 'view')
  @Get('lots/:id/profit')
  profit(@StationId() st: string, @Param('id') id: string) {
    return this.svc.lotProfit(st, id);
  }

  @Perm('supply', 'view')
  @Get('lots/:id')
  getLot(@StationId() st: string, @Param('id') id: string) {
    return this.svc.getLot(st, id);
  }

  @Perm('supply', 'add')
  @Post('lots')
  createLot(@StationId() st: string, @Body(new ZodPipe(lotSchema)) b: LotBody, @ReqCtx() ctx: Ctx) {
    return this.svc.createLot(st, b, ctx);
  }

  @Perm('supply', 'edit')
  @Put('lots/:id')
  updateLot(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(lotSchema)) b: LotBody, @ReqCtx() ctx: Ctx) {
    return this.svc.updateLot(st, id, b, ctx);
  }

  @Perm('supply', 'delete')
  @Delete('lots/:id')
  removeLot(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.removeLot(st, id, reason, ctx);
  }

  @Perm('supply', 'view')
  @Get('deliveries')
  listDeliveries(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery, @Query('lotId') lotId?: string) {
    return this.svc.listDeliveries(st, { ...q, lotId });
  }

  @Perm('supply', 'view')
  @Get('deliveries/:id')
  getDelivery(@StationId() st: string, @Param('id') id: string) {
    return this.svc.getDelivery(st, id);
  }

  @Perm('supply', 'add')
  @Post('deliveries')
  createDelivery(@StationId() st: string, @Body(new ZodPipe(deliverySchema)) b: DeliveryBody, @ReqCtx() ctx: Ctx) {
    return this.svc.createDelivery(st, b, ctx);
  }

  @Perm('supply', 'edit')
  @Put('deliveries/:id')
  updateDelivery(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(deliverySchema)) b: DeliveryBody, @ReqCtx() ctx: Ctx) {
    return this.svc.updateDelivery(st, id, b, ctx);
  }

  @Perm('supply', 'delete')
  @Delete('deliveries/:id')
  removeDelivery(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.removeDelivery(st, id, reason, ctx);
  }
}

@Module({ controllers: [SupplyController], providers: [SupplyService], exports: [SupplyService] })
export class SupplyModule {}
