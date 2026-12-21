import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly, ymd } from '../../common/dates';
import { D, liters, money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { BalancesService } from '../../core/balances.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { assertFound, assertPosted, docListWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts, reverseDocument } from '../common/doc.helpers';
import { findMissingSlips } from './missing-slips';

export { findMissingSlips } from './missing-slips';
export type { SlipRow, MissingSlip } from './missing-slips';

const SOURCE = 'CreditSale';

export const creditSaleSchema = z.object({
  customerId: z.string().uuid(),
  vehicleNo: zOptStr,
  slipBookNo: z.string().trim().min(1),
  slipNo: z.coerce.number().int().positive(),
  productId: z.string().uuid(),
  liters: zDecPos,
  rate: zDecPos.optional().nullable(),
  shiftId: z.string().uuid().optional().nullable(),
  employeeId: z.string().uuid().optional().nullable(),
  businessDate: zDate,
  remarks: zOptStr,
});
export type CreditSaleBody = z.infer<typeof creditSaleSchema>;

const checkLimitSchema = z.object({ customerId: z.string().uuid(), amount: zDecNonNeg.optional().default('0') });

@Injectable()
export class CreditSalesService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService, private balances: BalancesService,
  ) {}

  async list(stationId: string, q: ListQuery) {
    const s = q.search;
    const rows = await this.prisma.creditSale.findMany({
      where: {
        ...docListWhere(stationId, q),
        ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { vehicleNo: { contains: s, mode: 'insensitive' } }, { slipBookNo: { contains: s, mode: 'insensitive' } }, ...(/^\d+$/.test(s) ? [{ slipNo: Number(s) }] : [])] } : {}),
      },
      orderBy: [{ businessDate: 'desc' }, { slipBookNo: 'asc' }, { slipNo: 'asc' }],
    });
    const customers = rows.length ? await this.prisma.account.findMany({
      where: { stationId, id: { in: [...new Set(rows.map((row) => row.customerId))] } },
      select: { id: true, name: true },
    }) : [];
    const products = rows.length ? await this.prisma.product.findMany({
      where: { stationId, id: { in: [...new Set(rows.map((row) => row.productId))] } },
      select: { id: true, name: true },
    }) : [];
    const names = new Map(customers.map((customer) => [customer.id, customer.name]));
    const productNames = new Map(products.map((product) => [product.id, product.name]));
    return rows.map((row) => ({ ...row, customerName: names.get(row.customerId) ?? 'Missing customer record', productName: productNames.get(row.productId) ?? 'Missing product record' }));
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.creditSale.findFirst({ where: { id, stationId } }), 'Credit sale');
    const [customer, product] = await Promise.all([
      db.account.findUnique({ where: { id: doc.customerId }, select: { id: true, code: true, name: true } }),
      db.product.findUnique({ where: { id: doc.productId }, select: { id: true, name: true } }),
    ]);
    return { ...doc, customer, product, journal: await journalWithLines(db, doc.journalId) };
  }

  /** Credit limit check: current balance + amount vs creditLimit (0 / null = no limit). */
  async checkLimit(stationId: string, customerId: string, amount: string, db: Tx = this.prisma) {
    const cust = await ledger(db, stationId, customerId, 'Customer account', ['CUSTOMER', 'EMPLOYEE']);
    const station = await db.station.findUniqueOrThrow({ where: { id: stationId } });
    const balance = await this.balances.balance(cust.id, { db });
    const projected = balance.plus(D(amount));
    const limit = cust.creditLimit != null ? D(cust.creditLimit) : null;
    const exceeded = !!limit && limit.gt(0) && projected.gt(limit);
    return {
      customerId: cust.id, customer: cust.name, creditLimit: limit ? limit.toFixed(2) : null, balance: balance.toFixed(2), amount: money(amount).toFixed(2),
      projected: projected.toFixed(2), exceeded, mode: station.creditLimitMode,
      warning: exceeded ? `Credit limit of ${cust.name} exceeded: limit ${limit!.toFixed(2)}, balance after sale ${projected.toFixed(2)}` : null,
    };
  }

  private async build(tx: Tx, stationId: string, b: CreditSaleBody, selfId?: string) {
    await ledger(tx, stationId, b.customerId, 'Customer account', ['CUSTOMER', 'EMPLOYEE']);
    const product = await tx.product.findFirst({ where: { id: b.productId, stationId } });
    if (!product) throw new BadRequestException('Product not found');
    if (product.category !== 'FUEL') throw new BadRequestException('Credit fuel sale requires a fuel product');
    if (b.shiftId) {
      const shift = await tx.shift.findFirst({ where: { id: b.shiftId, stationId } });
      if (!shift) throw new BadRequestException('Shift not found');
      if (ymd(shift.businessDate) !== b.businessDate) throw new BadRequestException('Shift date must match sale date');
    }
    if (b.employeeId && !(await tx.employee.findFirst({ where: { id: b.employeeId, stationId } }))) throw new BadRequestException('Employee not found');
    const dup = await tx.creditSale.findFirst({
      where: { stationId, slipBookNo: b.slipBookNo, slipNo: b.slipNo, status: 'POSTED', ...(selfId ? { id: { not: selfId } } : {}) },
    });
    if (dup) throw new ConflictException(`Slip ${b.slipBookNo}/${b.slipNo} is already used (${dup.docNo})`);
    const rate = b.rate ? D(b.rate) : D(product.sellingRate);
    if (rate.lte(0)) throw new BadRequestException(`No selling rate set for ${product.name}`);
    const qty = liters(b.liters);
    const amount = money(qty.times(rate));
    const limit = await this.checkLimit(stationId, b.customerId, amount.toString(), tx);
    if (limit.exceeded && limit.mode === 'BLOCK') throw new BadRequestException(limit.warning);
    return { product, rate, qty, amount, warning: limit.warning };
  }

  private async post(tx: Tx, stationId: string, docId: string, b: CreditSaleBody, built: Awaited<ReturnType<CreditSalesService['build']>>, ctx: Ctx) {
    return this.posting.post(tx, {
      stationId, voucherType: 'CREDIT_SALE', businessDate: toDateOnly(b.businessDate), sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: `Credit sale slip ${b.slipBookNo}/${b.slipNo}: ${built.product.name} ${built.qty.toFixed(3)} L @ ${built.rate.toFixed(2)}${b.vehicleNo ? ` (${b.vehicleNo})` : ''}`,
      lines: [
        { accountId: b.customerId, debit: built.amount },
        { accountId: await this.setup.sysId(tx, stationId, SYS.PUMP_SALES_CONTROL), credit: built.amount },
      ],
    });
  }

  private data(b: CreditSaleBody, built: Awaited<ReturnType<CreditSalesService['build']>>) {
    return {
      customerId: b.customerId, vehicleNo: b.vehicleNo, slipBookNo: b.slipBookNo, slipNo: b.slipNo, productId: b.productId,
      liters: P(built.qty), rate: P(built.rate), amount: P(built.amount), shiftId: b.shiftId ?? null, employeeId: b.employeeId ?? null,
      businessDate: toDateOnly(b.businessDate), remarks: b.remarks,
    };
  }

  create(stationId: string, b: CreditSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const built = await this.build(tx, stationId, b);
      const doc = await tx.creditSale.create({ data: { stationId, docNo: '', createdById: ctx.user.id, ...this.data(b, built) } });
      const j = await this.post(tx, stationId, doc.id, b, built, ctx);
      await tx.creditSale.update({ where: { id: doc.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return { ...after, warning: built.warning };
    });
  }

  update(stationId: string, id: string, b: CreditSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Credit sale');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const built = await this.build(tx, stationId, b, id);
      await tx.creditSale.update({ where: { id }, data: this.data(b, built) });
      const j = await this.post(tx, stationId, id, b, built, ctx);
      await tx.creditSale.update({ where: { id }, data: { journalId: j.id } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return { ...after, warning: built.warning };
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Credit sale');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.creditSale.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }

  /** Missing slip numbers among posted credit sales (optionally one book / date range). */
  async missingSlips(stationId: string, q: ListQuery & { slipBookNo?: string }) {
    const rows = await this.prisma.creditSale.findMany({
      where: { ...docListWhere(stationId, { ...q, includeDeleted: false }), ...(q.slipBookNo ? { slipBookNo: q.slipBookNo } : {}) },
      select: { slipBookNo: true, slipNo: true },
    });
    return findMissingSlips(rows);
  }
}

@ApiTags('credit-sales')
@Controller('credit-sales')
export class CreditSalesController {
  constructor(private svc: CreditSalesService) {}

  @Perm('creditSales', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('creditSales', 'view')
  @Get('check-limit')
  checkLimit(@StationId() st: string, @Query(new ZodPipe(checkLimitSchema)) q: z.infer<typeof checkLimitSchema>) {
    return this.svc.checkLimit(st, q.customerId, q.amount);
  }

  @Perm('creditSales', 'view')
  @Get('missing-slips')
  missing(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery, @Query('slipBookNo') slipBookNo?: string) {
    return this.svc.missingSlips(st, { ...q, slipBookNo });
  }

  @Perm('creditSales', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('creditSales', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(creditSaleSchema)) b: CreditSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('creditSales', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(creditSaleSchema)) b: CreditSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('creditSales', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [CreditSalesController], providers: [CreditSalesService], exports: [CreditSalesService] })
export class CreditSalesModule {}
