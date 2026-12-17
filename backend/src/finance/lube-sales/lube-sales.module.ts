import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { D, liters, money, P, sum } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import {
  assertFound, assertPosted, docListWhere, journalWithLines, ListQuery, listQuerySchema, paymentAccount, postOpts, reverseDocument,
} from '../common/doc.helpers';

const SOURCE = 'LubeSale';

export const lubeSaleSchema = z.object({
  paymentMode: z.enum(['CASH', 'CREDIT', 'BANK']),
  customerId: z.string().uuid().optional().nullable(),
  bankAccountId: z.string().uuid().optional().nullable(),
  businessDate: zDate,
  shiftId: z.string().uuid().optional().nullable(),
  discount: zDecNonNeg.optional().default('0'),
  remarks: zOptStr,
  lines: z.array(z.object({ productId: z.string().uuid(), qty: zDecPos, rate: zDecPos.optional().nullable() })).min(1),
});
export type LubeSaleBody = z.infer<typeof lubeSaleSchema>;

@Injectable()
export class LubeSalesService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  list(stationId: string, q: ListQuery) {
    const s = q.search;
    return this.prisma.lubeSale.findMany({
      where: { ...docListWhere(stationId, q), ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { remarks: { contains: s, mode: 'insensitive' } }] } : {}) },
      include: { lines: true },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.lubeSale.findFirst({ where: { id, stationId }, include: { lines: true } }), 'Lubricant sale');
    const products = await db.product.findMany({ where: { id: { in: doc.lines.map((l) => l.productId) } }, select: { id: true, name: true } });
    const pname = new Map(products.map((p) => [p.id, p.name]));
    return { ...doc, lines: doc.lines.map((l) => ({ ...l, productName: pname.get(l.productId) ?? null })), journal: await journalWithLines(db, doc.journalId) };
  }

  /** Validate, issue stock (no negative stock) and post. Returns header totals + lines with cost. */
  private async apply(tx: Tx, stationId: string, docId: string, stockKey: string, b: LubeSaleBody, ctx: Ctx) {
    const businessDate = toDateOnly(b.businessDate);
    const debitAccountId = await paymentAccount(tx, this.setup, stationId, b.paymentMode, b.customerId, b.bankAccountId);
    if (b.shiftId && !(await tx.shift.findFirst({ where: { id: b.shiftId, stationId } }))) throw new BadRequestException('Shift not found');
    const lines = [];
    for (const l of b.lines) {
      const product = await tx.product.findFirst({ where: { id: l.productId, stationId } });
      if (!product) throw new BadRequestException('Product not found');
      if (product.category !== 'LUBRICANT') throw new BadRequestException(`${product.name} is not a lubricant / item; use direct sale for fuel`);
      const rate = l.rate ? D(l.rate) : D(product.sellingRate);
      if (rate.lte(0)) throw new BadRequestException(`No selling rate set for ${product.name}`);
      const qty = liters(l.qty);
      const cost = await this.inventory.issue(tx, { stationId, productId: product.id, qty, businessDate, type: 'LUBE_SALE', sourceType: SOURCE, sourceId: stockKey, allowNegative: false });
      lines.push({ product, qty, rate, amount: money(qty.times(rate)), costRate: cost.costRate, costValue: cost.value });
    }
    const subTotal = sum(lines.map((l) => l.amount));
    const discount = money(b.discount);
    if (discount.gt(subTotal)) throw new BadRequestException('Discount cannot exceed the sale amount');
    const total = subTotal.minus(discount);
    const cogs = sum(lines.map((l) => l.costValue));
    const [lubeSales, discountAcc, cogsAcc, lubeInv] = await Promise.all([
      this.setup.sysId(tx, stationId, SYS.LUBE_SALES), this.setup.sysId(tx, stationId, SYS.DISCOUNT_ALLOWED),
      this.setup.sysId(tx, stationId, SYS.COGS), this.setup.sysId(tx, stationId, SYS.LUBE_INVENTORY),
    ]);
    const j = await this.posting.post(tx, {
      stationId, voucherType: 'LUBE_SALE', businessDate, sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: `Lubricant sale (${b.paymentMode.toLowerCase()}): ${lines.map((l) => `${l.product.name} × ${l.qty.toFixed(3)}`).join(', ')}`,
      lines: [
        { accountId: debitAccountId, debit: total },
        { accountId: discountAcc, debit: discount },
        { accountId: lubeSales, credit: subTotal },
        { accountId: cogsAcc, debit: cogs, narration: 'Cost of lubricants sold' },
        { accountId: lubeInv, credit: cogs, narration: 'Cost of lubricants sold' },
      ],
    });
    return {
      journalId: j.id, voucherRef: j.voucherRef,
      header: {
        paymentMode: b.paymentMode, customerId: b.paymentMode === 'CREDIT' ? debitAccountId : null, bankAccountId: b.paymentMode === 'BANK' ? debitAccountId : null,
        businessDate, shiftId: b.shiftId ?? null, subTotal: P(subTotal), discount: P(discount), total: P(total), remarks: b.remarks,
      },
      lines: lines.map((l) => ({ productId: l.product.id, qty: P(l.qty), rate: P(l.rate), amount: P(l.amount), costRate: P(l.costRate) })),
    };
  }

  create(stationId: string, b: LubeSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const doc = await tx.lubeSale.create({
        data: { stationId, docNo: '', paymentMode: b.paymentMode, businessDate: toDateOnly(b.businessDate), subTotal: P(0), total: P(0), createdById: ctx.user.id },
      });
      const r = await this.apply(tx, stationId, doc.id, doc.id, b, ctx);
      await tx.lubeSale.update({ where: { id: doc.id }, data: { ...r.header, docNo: r.voucherRef, journalId: r.journalId, lines: { create: r.lines } } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return after;
    });
  }

  update(stationId: string, id: string, b: LubeSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Lubricant sale');
      const stockKey = await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const r = await this.apply(tx, stationId, id, stockKey, b, ctx);
      await tx.lubeSaleLine.deleteMany({ where: { lubeSaleId: id } });
      await tx.lubeSale.update({ where: { id }, data: { ...r.header, journalId: r.journalId, lines: { create: r.lines } } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Lubricant sale');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.lubeSale.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('lube-sales')
@Controller('lube-sales')
export class LubeSalesController {
  constructor(private svc: LubeSalesService) {}

  @Perm('lubeSales', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('lubeSales', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('lubeSales', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(lubeSaleSchema)) b: LubeSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('lubeSales', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(lubeSaleSchema)) b: LubeSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('lubeSales', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [LubeSalesController], providers: [LubeSalesService], exports: [LubeSalesService] })
export class LubeSalesModule {}
