import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { D, Decimal, liters, money, P, sum } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { tankDipToLiters } from '../common/calibration';
import {
  assertFound, assertPosted, docListWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts, reverseDocument, reverseStock,
} from '../common/doc.helpers';

const SOURCE = 'Purchase';

const lineSchema = z.object({
  productId: z.string().uuid(),
  tankId: z.string().uuid().optional().nullable(),
  qty: zDecPos,
  rate: zDecPos,
  dipBeforeMm: zDecNonNeg.optional().nullable(),
  dipAfterMm: zDecNonNeg.optional().nullable(),
});
export const purchaseSchema = z.object({
  supplierId: z.string().uuid(),
  invoiceNo: zOptStr,
  businessDate: zDate,
  tankerNo: zOptStr,
  freight: zDecNonNeg.optional().default('0'),
  tax: zDecNonNeg.optional().default('0'),
  remarks: zOptStr,
  lines: z.array(lineSchema).min(1),
});
export type PurchaseBody = z.infer<typeof purchaseSchema>;

@Injectable()
export class PurchasesService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  list(stationId: string, q: ListQuery) {
    const s = q.search;
    return this.prisma.purchase.findMany({
      where: {
        ...docListWhere(stationId, q),
        ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { invoiceNo: { contains: s, mode: 'insensitive' } }, { tankerNo: { contains: s, mode: 'insensitive' } }] } : {}),
      },
      include: { lines: true },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.purchase.findFirst({ where: { id, stationId }, include: { lines: true } }), 'Purchase');
    const supplier = await db.account.findUnique({ where: { id: doc.supplierId }, select: { id: true, code: true, name: true } });
    return { ...doc, supplier, journal: await journalWithLines(db, doc.journalId) };
  }

  /** Validate + compute lines (amount, capitalised freight/tax share, dip liters). */
  private async build(tx: Tx, stationId: string, b: PurchaseBody) {
    await ledger(tx, stationId, b.supplierId, 'Supplier');
    const freight = money(b.freight);
    const tax = money(b.tax);
    const extra = freight.plus(tax);
    const lines = [];
    for (const l of b.lines) {
      const product = await tx.product.findFirst({ where: { id: l.productId, stationId } });
      if (!product) throw new BadRequestException('Product not found');
      if (!product.active) throw new BadRequestException(`${product.name} is inactive`);
      let tankId: string | null = null;
      let dipBeforeL: Decimal | null = null;
      let dipAfterL: Decimal | null = null;
      let decantShortL: Decimal | null = null;
      const qty = liters(l.qty);
      if (product.category === 'FUEL') {
        if (!l.tankId) throw new BadRequestException(`Receiving tank is required for ${product.name}`);
        const tank = await tx.tank.findFirst({ where: { id: l.tankId, stationId } });
        if (!tank) throw new BadRequestException('Tank not found');
        if (tank.productId !== product.id) throw new BadRequestException(`Tank ${tank.name} does not hold ${product.name}`);
        tankId = tank.id;
        if (l.dipBeforeMm != null && l.dipAfterMm != null) {
          dipBeforeL = await tankDipToLiters(tx, tank.id, l.dipBeforeMm);
          dipAfterL = await tankDipToLiters(tx, tank.id, l.dipAfterMm);
          decantShortL = liters(dipAfterL.minus(dipBeforeL).minus(qty));
        }
      } else if (l.tankId) {
        throw new BadRequestException(`${product.name} is not a fuel product; no tank allowed`);
      }
      lines.push({
        product, tankId, qty, rate: D(l.rate), amount: money(qty.times(D(l.rate))),
        dipBeforeMm: l.dipBeforeMm ?? null, dipAfterMm: l.dipAfterMm ?? null, dipBeforeL, dipAfterL, decantShortL, cost: new Decimal(0),
      });
    }
    const subTotal = sum(lines.map((l) => l.amount));
    // apportion freight + tax by line amount; the last line takes the rounding remainder
    let allocated = new Decimal(0);
    lines.forEach((l, i) => {
      const share = i === lines.length - 1 ? extra.minus(allocated) : money(extra.times(l.amount).div(subTotal));
      allocated = allocated.plus(share);
      l.cost = l.amount.plus(share);
    });
    return { lines, freight, tax, subTotal, total: subTotal.plus(extra) };
  }

  /** Stock in + journal for the (already saved) purchase. */
  private async post(tx: Tx, stationId: string, docId: string, stockKey: string, b: PurchaseBody, built: Awaited<ReturnType<PurchasesService['build']>>, ctx: Ctx) {
    const businessDate = toDateOnly(b.businessDate);
    const byAccount = new Map<string, Decimal>();
    for (const l of built.lines) {
      await this.inventory.receive(tx, { stationId, productId: l.product.id, tankId: l.tankId, qty: l.qty, totalCost: l.cost, businessDate, type: 'PURCHASE', sourceType: SOURCE, sourceId: stockKey });
      const acc = await this.setup.inventoryAccountId(tx, l.product);
      byAccount.set(acc, (byAccount.get(acc) ?? new Decimal(0)).plus(l.cost));
    }
    const names = built.lines.map((l) => `${l.product.name} ${l.qty.toFixed(3)}`).join(', ');
    return this.posting.post(tx, {
      stationId, voucherType: 'PURCHASE', businessDate, sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: `Purchase${b.invoiceNo ? ` inv ${b.invoiceNo}` : ''}: ${names}`,
      lines: [
        ...[...byAccount].map(([accountId, v]) => ({ accountId, debit: v })),
        { accountId: b.supplierId, credit: built.total, narration: b.invoiceNo ? `Invoice ${b.invoiceNo}` : undefined },
      ],
    });
  }

  private lineRows(built: Awaited<ReturnType<PurchasesService['build']>>) {
    return built.lines.map((l) => ({
      productId: l.product.id, tankId: l.tankId, qty: P(l.qty), rate: P(l.rate), amount: P(l.amount),
      dipBeforeMm: l.dipBeforeMm != null ? P(l.dipBeforeMm) : null, dipAfterMm: l.dipAfterMm != null ? P(l.dipAfterMm) : null,
      dipBeforeL: l.dipBeforeL ? P(l.dipBeforeL) : null, dipAfterL: l.dipAfterL ? P(l.dipAfterL) : null, decantShortL: l.decantShortL ? P(l.decantShortL) : null,
    }));
  }

  private header(b: PurchaseBody, built: Awaited<ReturnType<PurchasesService['build']>>) {
    return {
      supplierId: b.supplierId, invoiceNo: b.invoiceNo, businessDate: toDateOnly(b.businessDate), tankerNo: b.tankerNo,
      freight: P(built.freight), tax: P(built.tax), total: P(built.total), remarks: b.remarks,
    };
  }

  create(stationId: string, b: PurchaseBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const built = await this.build(tx, stationId, b);
      const doc = await tx.purchase.create({ data: { stationId, docNo: '', createdById: ctx.user.id, ...this.header(b, built), lines: { create: this.lineRows(built) } } });
      const j = await this.post(tx, stationId, doc.id, doc.id, b, built, ctx);
      await tx.purchase.update({ where: { id: doc.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return after;
    });
  }

  update(stationId: string, id: string, b: PurchaseBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Purchase');
      const stockKey = await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const built = await this.build(tx, stationId, b);
      await tx.purchaseLine.deleteMany({ where: { purchaseId: id } });
      await tx.purchase.update({ where: { id }, data: { ...this.header(b, built), lines: { create: this.lineRows(built) } } });
      const j = await this.post(tx, stationId, id, stockKey, b, built, ctx);
      await tx.purchase.update({ where: { id }, data: { journalId: j.id } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Purchase');
      await this.posting.reverseSource(tx, SOURCE, id, { ...postOpts(ctx), narration: `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}` });
      await reverseStock(tx, this.inventory, SOURCE, id);
      await tx.purchase.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date(), remarks: reason ? `${before.remarks ?? ''} [Deleted: ${reason}]`.trim() : before.remarks } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('purchases')
@Controller('purchases')
export class PurchasesController {
  constructor(private svc: PurchasesService) {}

  @Perm('purchases', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('purchases', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('purchases', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(purchaseSchema)) b: PurchaseBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('purchases', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(purchaseSchema)) b: PurchaseBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('purchases', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [PurchasesController], providers: [PurchasesService], exports: [PurchasesService] })
export class PurchasesModule {}
