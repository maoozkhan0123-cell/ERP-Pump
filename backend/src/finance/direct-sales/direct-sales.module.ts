import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { D, liters, money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import {
  assertFound, assertPosted, docListWhere, journalWithLines, ListQuery, listQuerySchema, paymentAccount, postOpts, reverseDocument,
} from '../common/doc.helpers';

const SOURCE = 'DirectSale';

export const directSaleSchema = z.object({
  paymentMode: z.enum(['CASH', 'CREDIT', 'BANK']),
  customerId: z.string().uuid().optional().nullable(),
  bankAccountId: z.string().uuid().optional().nullable(),
  partyName: zOptStr,
  vehicleNo: zOptStr,
  tankId: z.string().uuid(),
  liters: zDecPos,
  rate: zDecPos.optional().nullable(),
  businessDate: zDate,
  shiftId: z.string().uuid().optional().nullable(),
  remarks: zOptStr,
});
export type DirectSaleBody = z.infer<typeof directSaleSchema>;

@Injectable()
export class DirectSalesService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  list(stationId: string, q: ListQuery) {
    const s = q.search;
    return this.prisma.directSale.findMany({
      where: {
        ...docListWhere(stationId, q),
        ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { partyName: { contains: s, mode: 'insensitive' } }, { vehicleNo: { contains: s, mode: 'insensitive' } }] } : {}),
      },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.directSale.findFirst({ where: { id, stationId } }), 'Direct sale');
    const [tank, product] = await Promise.all([
      db.tank.findUnique({ where: { id: doc.tankId }, select: { id: true, name: true } }),
      db.product.findUnique({ where: { id: doc.productId }, select: { id: true, name: true } }),
    ]);
    return { ...doc, tank, product, journal: await journalWithLines(db, doc.journalId) };
  }

  private async apply(tx: Tx, stationId: string, docId: string, stockKey: string, b: DirectSaleBody, ctx: Ctx) {
    const businessDate = toDateOnly(b.businessDate);
    const debitAccountId = await paymentAccount(tx, this.setup, stationId, b.paymentMode, b.customerId, b.bankAccountId);
    const tank = await tx.tank.findFirst({ where: { id: b.tankId, stationId }, include: { product: true } });
    if (!tank) throw new BadRequestException('Tank not found');
    if (b.shiftId && !(await tx.shift.findFirst({ where: { id: b.shiftId, stationId } }))) throw new BadRequestException('Shift not found');
    const product = tank.product;
    const rate = b.rate ? D(b.rate) : D(product.sellingRate);
    if (rate.lte(0)) throw new BadRequestException(`No selling rate set for ${product.name}`);
    const qty = liters(b.liters);
    const amount = money(qty.times(rate));
    const cost = await this.inventory.issue(tx, { stationId, productId: product.id, tankId: tank.id, qty, businessDate, type: 'DIRECT_SALE', sourceType: SOURCE, sourceId: stockKey });
    const j = await this.posting.post(tx, {
      stationId, voucherType: 'DIRECT_SALE', businessDate, sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: `D sale ${product.name} ${qty.toFixed(3)} L @ ${rate.toFixed(2)} from ${tank.name}${b.partyName ? ` to ${b.partyName}` : ''}${b.vehicleNo ? ` (${b.vehicleNo})` : ''}`,
      lines: [
        { accountId: debitAccountId, debit: amount },
        { accountId: await this.setup.fuelSalesId(tx, stationId, product.id), credit: amount },
        { accountId: await this.setup.sysId(tx, stationId, SYS.COGS), debit: cost.value, narration: `Cost of ${product.name}` },
        { accountId: await this.setup.fuelInventoryId(tx, stationId, product.id), credit: cost.value, narration: `Cost of ${product.name}` },
      ],
    });
    return {
      journal: j,
      data: {
        paymentMode: b.paymentMode, customerId: b.paymentMode === 'CREDIT' ? debitAccountId : null, partyName: b.partyName, vehicleNo: b.vehicleNo,
        tankId: tank.id, productId: product.id, liters: P(qty), rate: P(rate), amount: P(amount), costRate: P(cost.costRate),
        businessDate, shiftId: b.shiftId ?? null, remarks: b.remarks,
      },
    };
  }

  create(stationId: string, b: DirectSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const tank = await tx.tank.findFirst({ where: { id: b.tankId, stationId } });
      if (!tank) throw new BadRequestException('Tank not found');
      const doc = await tx.directSale.create({
        data: {
          stationId, docNo: '', paymentMode: b.paymentMode, tankId: tank.id, productId: tank.productId, liters: P(0), rate: P(0), amount: P(0), costRate: P(0),
          businessDate: toDateOnly(b.businessDate), createdById: ctx.user.id,
        },
      });
      const r = await this.apply(tx, stationId, doc.id, doc.id, b, ctx);
      await tx.directSale.update({ where: { id: doc.id }, data: { ...r.data, docNo: r.journal.voucherRef, journalId: r.journal.id } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return after;
    });
  }

  update(stationId: string, id: string, b: DirectSaleBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Direct sale');
      const stockKey = await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const r = await this.apply(tx, stationId, id, stockKey, b, ctx);
      await tx.directSale.update({ where: { id }, data: { ...r.data, journalId: r.journal.id } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Direct sale');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.directSale.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('direct-sales')
@Controller('direct-sales')
export class DirectSalesController {
  constructor(private svc: DirectSalesService) {}

  @Perm('directSales', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('directSales', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('directSales', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(directSaleSchema)) b: DirectSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('directSales', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(directSaleSchema)) b: DirectSaleBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('directSales', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [DirectSalesController], providers: [DirectSalesService], exports: [DirectSalesService] })
export class DirectSalesModule {}
