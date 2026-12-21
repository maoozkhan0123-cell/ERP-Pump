import { BadRequestException, Body, Controller, Get, Injectable, Module, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, Roles, StationId } from '../../common/auth.decorators';
import { toDateOnly, todayPk, ymd } from '../../common/dates';
import { D, Decimal, money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { BalancesService } from '../../core/balances.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { dateWhere, postOpts } from '../common/doc.helpers';

// ───────────────────────────── Denominations ─────────────────────────────

export const NOTES = ['5000', '1000', '500', '100', '50', '20', '10'] as const;

const zNote = z.coerce.number().int().min(0).optional().default(0);
export const countsSchema = z.object({
  '5000': zNote, '1000': zNote, '500': zNote, '100': zNote, '50': zNote, '20': zNote, '10': zNote,
  coins: zDecNonNeg.optional().default('0'),
});

const denominationSchema = z.object({ businessDate: zDate, counts: countsSchema, remarks: zOptStr });
const dateQuery = z.object({ date: zDate.optional() });

/** Total of a denomination count: Σ note × count + coins amount. */
export function denominationTotal(counts: Record<string, number | string>): Decimal {
  let t = new Decimal(0);
  for (const n of NOTES) t = t.plus(D(n).times(D(counts[n] ?? 0)));
  return money(t.plus(D(counts.coins ?? 0)));
}

@Injectable()
export class DenominationsService {
  constructor(private prisma: PrismaService, private setup: AccountsSetupService, private balances: BalancesService, private audit: AuditService) {}

  async systemCash(stationId: string, date: Date, db: Tx = this.prisma) {
    const cash = await this.setup.sysId(db, stationId, SYS.CASH_IN_HAND);
    return money(await this.balances.balanceAsOf(cash, date, db));
  }

  list(stationId: string, date?: string) {
    return this.prisma.denomination.findMany({
      where: { stationId, ...(date ? { businessDate: toDateOnly(date) } : {}) },
      include: { shift: { select: { id: true, docNo: true, template: { select: { name: true } } } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /** End-of-day count (one per date, not tied to a shift): saving again replaces the count. */
  save(stationId: string, b: z.infer<typeof denominationSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const businessDate = toDateOnly(b.businessDate);
      const total = denominationTotal(b.counts);
      const systemCash = await this.systemCash(stationId, businessDate, tx);
      const data = { counts: b.counts, total: P(total), systemCash: P(systemCash), difference: P(total.minus(systemCash)), remarks: b.remarks };
      const existing = await tx.denomination.findFirst({ where: { stationId, businessDate, shiftId: null } });
      const row = existing
        ? await tx.denomination.update({ where: { id: existing.id }, data })
        : await tx.denomination.create({ data: { stationId, businessDate, createdById: ctx.user.id, ...data } });
      await this.audit.log(tx, ctx, existing ? 'UPDATE' : 'CREATE', 'Denomination', row.id, existing, row);
      return row;
    });
  }
}

@ApiTags('denominations')
@Controller('denominations')
export class DenominationsController {
  constructor(private svc: DenominationsService) {}

  @Perm('denomination', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(dateQuery)) q: z.infer<typeof dateQuery>) {
    return this.svc.list(st, q.date);
  }

  @Perm('denomination', 'view')
  @Get('system-cash')
  async systemCash(@StationId() st: string, @Query(new ZodPipe(dateQuery)) q: z.infer<typeof dateQuery>) {
    const date = q.date ? toDateOnly(q.date) : todayPk();
    return { date: ymd(date), systemCash: (await this.svc.systemCash(st, date)).toFixed(2) };
  }

  @Perm('denomination', 'add')
  @Post()
  save(@StationId() st: string, @Body(new ZodPipe(denominationSchema)) b: z.infer<typeof denominationSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.save(st, b, ctx);
  }
}

// ───────────────────────────── Day close ─────────────────────────────

const closeSchema = z.object({ businessDate: zDate, remarks: zOptStr });
const reopenSchema = z.object({ businessDate: zDate, reason: z.string().trim().min(1) });
const rangeQuery = z.object({ from: zDate.optional(), to: zDate.optional() });
const statusQuery = z.object({ date: zDate });

const DAY_CLOSE = 'DayClose';

@Injectable()
export class DayCloseService {
  constructor(private prisma: PrismaService, private posting: PostingService, private setup: AccountsSetupService, private audit: AuditService, private denominations: DenominationsService) {}

  /** Σ(Dr − Cr) of Pump Sales Control lines dated on this business date. */
  async pscForDate(db: Tx, stationId: string, businessDate: Date) {
    const psc = await this.setup.sysId(db, stationId, SYS.PUMP_SALES_CONTROL);
    const agg = await db.journalLine.aggregate({ where: { accountId: psc, businessDate }, _sum: { debit: true, credit: true } });
    return { pscId: psc, balance: D(agg._sum.debit).minus(D(agg._sum.credit)) };
  }

  async status(stationId: string, date: string, db: Tx = this.prisma) {
    const businessDate = toDateOnly(date);
    const [dc, openShifts, psc, shiftCount, cashCount, cashBookBalance] = await Promise.all([
      db.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } }),
      db.shift.findMany({ where: { stationId, businessDate, status: 'OPEN' }, select: { id: true, docNo: true, openedAt: true, template: { select: { name: true } } } }),
      this.pscForDate(db, stationId, businessDate),
      db.shift.count({ where: { stationId, businessDate } }),
      db.denomination.findFirst({ where: { stationId, businessDate, shiftId: null }, orderBy: { createdAt: 'desc' } }),
      this.denominations.systemCash(stationId, businessDate, db),
    ]);
    const closed = !!dc?.closed;
    const cashDifference = cashCount ? money(D(cashCount.total).minus(cashBookBalance)) : null;
    return {
      date: ymd(businessDate), closed, closedAt: dc?.closedAt ?? null, openShifts, shiftCount, pumpSalesControl: psc.balance.toFixed(2),
      cashCount: cashCount ? { id: cashCount.id, total: cashCount.total.toFixed(2), recordedAt: cashCount.createdAt } : null,
      cashBookBalance: cashBookBalance.toFixed(2), cashDifference: cashDifference?.toFixed(2) ?? null,
      canClose: !closed && shiftCount > 0 && openShifts.length === 0 && psc.balance.isZero() && cashDifference?.isZero() === true,
      remarksRequired: false, dayClose: dc,
    };
  }

  list(stationId: string, q: z.infer<typeof rangeQuery>) {
    const bd = dateWhere(q.from, q.to);
    return this.prisma.dayClose.findMany({ where: { stationId, ...(bd ? { businessDate: bd } : {}) }, orderBy: { businessDate: 'desc' } });
  }

  /**
   * Close a business date only after shifts, Pump Sales Control and physical cash are reconciled.
   * An unexplained balance must be resolved through a separately authorized transaction.
   */
  close(stationId: string, b: z.infer<typeof closeSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const businessDate = toDateOnly(b.businessDate);
      const existing = await tx.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } });
      if (existing?.closed) throw new BadRequestException(`${ymd(businessDate)} is already closed`);
      const shiftCount = await tx.shift.count({ where: { stationId, businessDate } });
      if (!shiftCount) throw new BadRequestException(`No shift is recorded for ${ymd(businessDate)}`);
      const open = await tx.shift.count({ where: { stationId, businessDate, status: 'OPEN' } });
      if (open) throw new BadRequestException(`Close all shifts of ${ymd(businessDate)} first (${open} still open)`);
      const { balance } = await this.pscForDate(tx, stationId, businessDate);
      if (!balance.isZero()) throw new BadRequestException(`Pump Sales Control for ${ymd(businessDate)} is ${balance.toFixed(2)}. Reconcile the underlying sales and collections before closing.`);
      const cashCount = await tx.denomination.findFirst({ where: { stationId, businessDate, shiftId: null }, orderBy: { createdAt: 'desc' } });
      if (!cashCount) throw new BadRequestException(`Save a physical cash count for ${ymd(businessDate)} before closing.`);
      const cashBookBalance = await this.denominations.systemCash(stationId, businessDate, tx);
      const cashDifference = money(D(cashCount.total).minus(cashBookBalance));
      if (!cashDifference.isZero()) throw new BadRequestException(`Physical cash differs from the cash book by ${cashDifference.toFixed(2)}. Reconcile the underlying transactions and recount before closing.`);
      const journalId: string | null = null;
      const data = { closed: true, closedAt: new Date(), closedById: ctx.user.id, pumpControlDiff: P(balance), journalId, remarks: b.remarks, reopenedAt: null, reopenedById: null };
      const row = existing
        ? await tx.dayClose.update({ where: { id: existing.id }, data })
        : await tx.dayClose.create({ data: { stationId, businessDate, ...data } });
      await this.audit.log(tx, ctx, 'CLOSE', DAY_CLOSE, row.id, existing, row);
      return { ...row, status: await this.status(stationId, b.businessDate, tx) };
    });
  }

  /** Admin only: reopen a closed date and reverse its day-close difference journal. */
  reopen(stationId: string, b: z.infer<typeof reopenSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const businessDate = toDateOnly(b.businessDate);
      const before = await tx.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } });
      if (!before?.closed) throw new BadRequestException(`${ymd(businessDate)} is not closed`);
      const row = await tx.dayClose.update({ where: { id: before.id }, data: { closed: false, reopenedAt: new Date(), reopenedById: ctx.user.id, journalId: null } });
      if (before.journalId) {
        const j = await tx.journal.findUnique({ where: { id: before.journalId } });
        if (j && !j.isReversed) await this.posting.reverse(tx, j.id, { ...postOpts(ctx), narration: `Day reopened ${ymd(businessDate)}: ${b.reason}` });
      }
      await this.audit.log(tx, ctx, 'REOPEN', DAY_CLOSE, row.id, before, { ...row, reason: b.reason });
      return row;
    });
  }
}

@ApiTags('day-close')
@Controller('day-close')
export class DayCloseController {
  constructor(private svc: DayCloseService) {}

  @Perm('dayClose', 'view')
  @Get('status')
  status(@StationId() st: string, @Query(new ZodPipe(statusQuery)) q: z.infer<typeof statusQuery>) {
    return this.svc.status(st, q.date);
  }

  @Perm('dayClose', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(rangeQuery)) q: z.infer<typeof rangeQuery>) {
    return this.svc.list(st, q);
  }

  @Perm('dayClose', 'add')
  @Post()
  close(@StationId() st: string, @Body(new ZodPipe(closeSchema)) b: z.infer<typeof closeSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.close(st, b, ctx);
  }

  @Roles('ADMIN')
  @Perm('dayClose', 'edit')
  @Post('reopen')
  reopen(@StationId() st: string, @Body(new ZodPipe(reopenSchema)) b: z.infer<typeof reopenSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.reopen(st, b, ctx);
  }
}

@Module({ controllers: [DenominationsController, DayCloseController], providers: [DenominationsService, DayCloseService], exports: [DenominationsService, DayCloseService] })
export class DayCloseModule {}
