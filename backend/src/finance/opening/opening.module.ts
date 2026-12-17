import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, Roles, StationId } from '../../common/auth.decorators';
import { toDateOnly, ymd } from '../../common/dates';
import { D, Decimal, liters, money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zDecPos } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingLine, PostingService } from '../../core/posting.service';
import { PrismaService } from '../../prisma/prisma.service';
import { journalWithLines, ledger, postOpts, reverseStock } from '../common/doc.helpers';

/**
 * Go-live opening balances. Everything is posted as ONE OPENING journal against Opening Balance Equity
 * (sourceType 'OpeningBalance', sourceId = a uuid per submission). Account.openingBalance is deliberately left at 0:
 * BalancesService adds Account.openingBalance on top of journal lines, so storing it too would double count.
 */
const SOURCE = 'OpeningBalance';

const openingSchema = z.object({
  asOfDate: zDate,
  accounts: z.array(z.object({ accountId: z.string().uuid(), amount: zDecPos, type: z.enum(['DR', 'CR']) })).optional().default([]),
  tanks: z.array(z.object({ tankId: z.string().uuid(), qty: zDecPos, rate: zDecNonNeg })).optional().default([]),
  lubricants: z.array(z.object({ productId: z.string().uuid(), qty: zDecPos, rate: zDecNonNeg })).optional().default([]),
  meters: z.array(z.object({ nozzleId: z.string().uuid(), meter: zDecNonNeg })).optional().default([]),
});
type OpeningBody = z.infer<typeof openingSchema>;

@Injectable()
export class OpeningService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  /** All OPENING journals posted for the station (with lines + account names) and the opening stock movements. */
  async list(stationId: string) {
    const js = await this.prisma.journal.findMany({ where: { stationId, voucherType: 'OPENING' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    const journals = [];
    for (const j of js) journals.push(await journalWithLines(this.prisma, j.id));
    const stock = await this.prisma.stockMovement.findMany({ where: { stationId, type: 'OPENING' }, orderBy: { createdAt: 'asc' } });
    const meters = await this.prisma.meterAdjustment.findMany({ where: { stationId, reason: { startsWith: 'Opening meter' } }, orderBy: { createdAt: 'asc' } });
    return { journals, stock, meters };
  }

  post(stationId: string, b: OpeningBody, ctx: Ctx) {
    if (!b.accounts.length && !b.tanks.length && !b.lubricants.length && !b.meters.length) throw new BadRequestException('Nothing to post');
    return this.prisma.tx(async (tx) => {
      const id = randomUUID();
      const businessDate = toDateOnly(b.asOfDate);
      const lines: PostingLine[] = [];
      for (const a of b.accounts) {
        const acc = await ledger(tx, stationId, a.accountId, 'Opening account');
        lines.push({ accountId: acc.id, [a.type === 'DR' ? 'debit' : 'credit']: money(a.amount), narration: 'Opening balance' });
      }
      for (const t of b.tanks) {
        const tank = await tx.tank.findFirst({ where: { id: t.tankId, stationId }, include: { product: true } });
        if (!tank) throw new BadRequestException('Tank not found');
        const value = money(liters(t.qty).times(D(t.rate)));
        await this.inventory.receive(tx, { stationId, productId: tank.productId, tankId: tank.id, qty: t.qty, totalCost: value, businessDate, type: 'OPENING', sourceType: SOURCE, sourceId: id });
        lines.push({ accountId: await this.setup.inventoryAccountId(tx, tank.product), debit: value, narration: `Opening stock ${tank.name} ${liters(t.qty).toFixed(3)} L` });
      }
      for (const l of b.lubricants) {
        const p = await tx.product.findFirst({ where: { id: l.productId, stationId } });
        if (!p) throw new BadRequestException('Product not found');
        if (p.category !== 'LUBRICANT') throw new BadRequestException(`${p.name} is fuel; enter its opening stock per tank`);
        const value = money(liters(l.qty).times(D(l.rate)));
        await this.inventory.receive(tx, { stationId, productId: p.id, qty: l.qty, totalCost: value, businessDate, type: 'OPENING', sourceType: SOURCE, sourceId: id });
        lines.push({ accountId: await this.setup.inventoryAccountId(tx, p), debit: value, narration: `Opening stock ${p.name} ${liters(l.qty).toFixed(3)}` });
      }
      let journal = null;
      const net = lines.reduce((s, l) => s.plus(D(l.debit)).minus(D(l.credit)), new Decimal(0));
      if (lines.length) {
        const equity = await this.setup.sysId(tx, stationId, SYS.OPENING_EQUITY);
        if (!net.isZero()) lines.push({ accountId: equity, ...(net.gt(0) ? { credit: net } : { debit: net.abs() }), narration: 'Opening balance equity' });
        journal = await this.posting.post(tx, { stationId, voucherType: 'OPENING', businessDate, sourceType: SOURCE, sourceId: id, narration: `Opening balances as of ${ymd(businessDate)}`, ...postOpts(ctx), lines });
      }
      for (const m of b.meters) {
        const n = await tx.nozzle.findFirst({ where: { id: m.nozzleId, stationId } });
        if (!n) throw new BadRequestException('Nozzle not found');
        await tx.meterAdjustment.create({ data: { stationId, nozzleId: n.id, oldMeter: n.currentMeter, newMeter: P(m.meter), reason: 'Opening meter', createdById: ctx.user.id } });
        await tx.nozzle.update({ where: { id: n.id }, data: { currentMeter: P(m.meter) } });
      }
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, id, null, { ...b, journalId: journal?.id ?? null });
      return { id, journalId: journal?.id ?? null, docNo: journal?.voucherRef ?? null, journal: journal ? await journalWithLines(tx, journal.id) : null };
    });
  }

  /** Correct a wrong opening entry: reverse its journal and stock (meters are re-set with a new opening entry). */
  remove(stationId: string, id: string, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const js = await tx.journal.findMany({ where: { stationId, sourceType: SOURCE, sourceId: id, voucherType: 'OPENING' } });
      if (!js.length) throw new NotFoundException('Opening entry not found');
      const before = await journalWithLines(tx, js[0].id);
      await this.posting.reverseSource(tx, SOURCE, id, { ...postOpts(ctx), narration: 'Opening entry deleted' });
      await reverseStock(tx, this.inventory, SOURCE, id);
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, null);
      return { ok: true, id };
    });
  }
}

@ApiTags('opening-balances')
@Controller('opening-balances')
export class OpeningController {
  constructor(private svc: OpeningService) {}

  @Perm('openingBalances', 'view')
  @Get()
  list(@StationId() st: string) {
    return this.svc.list(st);
  }

  @Perm('openingBalances', 'add')
  @Post()
  post(@StationId() st: string, @Body(new ZodPipe(openingSchema)) b: OpeningBody, @ReqCtx() ctx: Ctx) {
    return this.svc.post(st, b, ctx);
  }

  @Roles('ADMIN', 'MANAGER')
  @Perm('openingBalances', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, ctx);
  }
}

// ───────────────────────────── Financial years ─────────────────────────────

const YEAR_CLOSE = 'FinancialYear';

@Injectable()
export class FinancialYearsService {
  constructor(private prisma: PrismaService, private posting: PostingService, private setup: AccountsSetupService, private audit: AuditService) {}

  list(stationId: string) {
    return this.prisma.financialYear.findMany({ where: { stationId }, orderBy: { startDate: 'desc' } });
  }

  /**
   * Close a year: one YEAR_CLOSE journal (dated the FY end) zeroes every income/expense ledger's movement for the year
   * into Retained Earnings. Balance-sheet accounts carry forward on their own because balances are cumulative.
   */
  close(stationId: string, id: string, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const fy = await tx.financialYear.findFirst({ where: { id, stationId } });
      if (!fy) throw new NotFoundException('Financial year not found');
      if (fy.closed) throw new BadRequestException(`Financial year ${fy.name} is already closed`);
      const rows = await tx.journalLine.groupBy({
        by: ['accountId'],
        where: { stationId, businessDate: { gte: fy.startDate, lte: fy.endDate }, account: { nature: { in: ['INCOME', 'EXPENSE'] } } },
        _sum: { debit: true, credit: true },
      });
      const lines: PostingLine[] = [];
      let net = new Decimal(0); // Σ(Dr − Cr) of P&L = −profit
      for (const r of rows) {
        const bal = D(r._sum.debit).minus(D(r._sum.credit));
        if (bal.isZero()) continue;
        net = net.plus(bal);
        lines.push(bal.gt(0) ? { accountId: r.accountId, credit: bal } : { accountId: r.accountId, debit: bal.abs() });
      }
      let journalId: string | null = null;
      if (lines.length) {
        const re = await this.setup.sysId(tx, stationId, SYS.RETAINED_EARNINGS);
        if (!net.isZero()) lines.push(net.gt(0) ? { accountId: re, debit: net, narration: 'Net loss for the year' } : { accountId: re, credit: net.abs(), narration: 'Net profit for the year' });
        const j = await this.posting.post(tx, {
          stationId, voucherType: 'YEAR_CLOSE', businessDate: fy.endDate, sourceType: YEAR_CLOSE, sourceId: fy.id, ignoreLock: true, ...postOpts(ctx),
          narration: `Year close ${fy.name}: income & expenses to Retained Earnings`, lines,
        });
        journalId = j.id;
      }
      const after = await tx.financialYear.update({ where: { id }, data: { closed: true, closedAt: new Date() } });
      await this.audit.log(tx, ctx, 'CLOSE', YEAR_CLOSE, id, fy, { ...after, journalId, netProfit: net.neg().toFixed(2) });
      return { ...after, journalId, netProfit: net.neg().toFixed(2) };
    });
  }
}

@ApiTags('financial-years')
@Controller('financial-years')
export class FinancialYearsController {
  constructor(private svc: FinancialYearsService) {}

  @Perm('financialYear', 'view')
  @Get()
  list(@StationId() st: string) {
    return this.svc.list(st);
  }

  @Roles('ADMIN')
  @Perm('financialYear', 'edit')
  @Post(':id/close')
  close(@StationId() st: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.svc.close(st, id, ctx);
  }
}

@Module({ controllers: [OpeningController, FinancialYearsController], providers: [OpeningService, FinancialYearsService] })
export class OpeningModule {}
