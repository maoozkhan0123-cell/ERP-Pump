import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Journal, Role, VoucherType } from '@prisma/client';
import { Tx } from '../prisma/prisma.service';
import { D, Decimal, DecimalLike, money, P } from '../common/decimal';
import { ymd } from '../common/dates';

export interface PostingLine {
  accountId: string;
  debit?: DecimalLike;
  credit?: DecimalLike;
  narration?: string;
  chequeNo?: string;
}

export interface PostingInput {
  stationId: string;
  voucherType: VoucherType;
  businessDate: Date; // date-only
  date?: Date; // exact instant (defaults to now)
  narration?: string;
  sourceType?: string;
  sourceId?: string;
  userId?: string;
  userRole?: Role;
  lines: PostingLine[];
  /** Skip the day-lock check (used by day close / year close themselves). */
  ignoreLock?: boolean;
}

const PREFIX: Record<VoucherType, string> = {
  OPENING: 'OB', METER_SALE: 'MR', TANK_DIP: 'TD', PURCHASE: 'PI', CREDIT_SALE: 'CS', COLLECTION: 'CL',
  LUBE_SALE: 'LS', DIRECT_SALE: 'DS', SUPPLY_IN: 'SI', SUPPLY_OUT: 'SO', CASH_IN: 'CI', CASH_OUT: 'CO',
  EXPENSE: 'EX', BANK: 'BK', JOURNAL: 'JV', SHIFT_CLOSE: 'SC', DAY_CLOSE: 'DC', YEAR_CLOSE: 'YC', REVERSAL: 'RV',
};

/**
 * THE ONLY place that writes Journal / JournalLine rows.
 * Every call must run inside the caller's DB transaction (tx) so that the business document,
 * stock movements and the journal commit or roll back together.
 */
@Injectable()
export class PostingService {
  /** Resolve (or create) the financial year (Jul–Jun, Pakistan convention) containing a date. */
  async financialYear(tx: Tx, stationId: string, businessDate: Date) {
    const fy = await tx.financialYear.findFirst({
      where: { stationId, startDate: { lte: businessDate }, endDate: { gte: businessDate } },
    });
    if (fy) {
      return fy;
    }
    const y = businessDate.getUTCFullYear();
    const startYear = businessDate.getUTCMonth() >= 6 ? y : y - 1;
    const name = `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
    return tx.financialYear.upsert({
      where: { stationId_name: { stationId, name } },
      update: {},
      create: {
        stationId, name,
        startDate: new Date(Date.UTC(startYear, 6, 1)),
        endDate: new Date(Date.UTC(startYear + 1, 5, 30)),
      },
    });
  }

  /** Gap-free sequence: row is locked with SELECT ... FOR UPDATE until the transaction ends. */
  async nextNumber(tx: Tx, stationId: string, financialYearId: string, voucherType: VoucherType): Promise<number> {
    await tx.voucherSequence.upsert({
      where: { stationId_financialYearId_voucherType: { stationId, financialYearId, voucherType } },
      update: {},
      create: { stationId, financialYearId, voucherType, lastNo: 0 },
    });
    const rows = await tx.$queryRaw<{ id: string; lastNo: number }[]>`
      SELECT id, "lastNo" FROM "VoucherSequence"
      WHERE "stationId" = ${stationId} AND "financialYearId" = ${financialYearId} AND "voucherType" = ${voucherType}::"VoucherType"
      FOR UPDATE`;
    const next = rows[0].lastNo + 1;
    await tx.voucherSequence.update({ where: { id: rows[0].id }, data: { lastNo: next } });
    return next;
  }

  /** Allocate a document number (e.g. for a shift's meter-reading invoice) without posting. */
  async nextDocRef(tx: Tx, stationId: string, voucherType: VoucherType, businessDate: Date): Promise<string> {
    const fy = await this.financialYear(tx, stationId, businessDate);
    const no = await this.nextNumber(tx, stationId, fy.id, voucherType);
    return `${PREFIX[voucherType]}-${fy.name}-${String(no).padStart(5, '0')}`;
  }

  /** Throws when the business date is day-closed (Admin may override). */
  async assertDateOpen(tx: Tx, stationId: string, businessDate: Date, role?: Role) {
    const dc = await tx.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } });
    if (dc?.closed && role !== 'ADMIN') throw new ForbiddenException(`Date ${ymd(businessDate)} is closed. Only Admin can post to a closed day.`);
    const fy = await tx.financialYear.findFirst({ where: { stationId, startDate: { lte: businessDate }, endDate: { gte: businessDate } } });
    if (fy?.closed) throw new ForbiddenException(`Financial year ${fy.name} is closed.`);
  }

  async post(tx: Tx, input: PostingInput): Promise<Journal> {
    const lines = input.lines
      .map((l) => ({ ...l, debit: money(l.debit), credit: money(l.credit) }))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero());

    if (lines.length < 2) throw new BadRequestException('A journal needs at least two non-zero lines');
    let dr = new Decimal(0);
    let cr = new Decimal(0);
    for (const l of lines) {
      if (!l.accountId) throw new BadRequestException('Journal line without account');
      if (l.debit.isNegative() || l.credit.isNegative()) throw new BadRequestException('Negative amounts are not allowed in journal lines');
      if (!l.debit.isZero() && !l.credit.isZero()) throw new BadRequestException('A line cannot have both debit and credit');
      dr = dr.plus(l.debit);
      cr = cr.plus(l.credit);
    }
    if (!dr.equals(cr)) throw new BadRequestException(`Unbalanced journal: Dr ${dr.toFixed(2)} ≠ Cr ${cr.toFixed(2)}`);

    // every account must belong to this station and be a posting (non-group) ledger
    const ids = [...new Set(lines.map((l) => l.accountId))];
    const accts = await tx.account.findMany({ where: { id: { in: ids } }, select: { id: true, stationId: true, isGroup: true, name: true } });
    if (accts.length !== ids.length) throw new BadRequestException('Unknown account in journal');
    for (const a of accts) {
      if (a.stationId !== input.stationId) throw new BadRequestException(`Account ${a.name} belongs to another station`);
      if (a.isGroup) throw new BadRequestException(`Cannot post to group account ${a.name}`);
    }

    if (!input.ignoreLock) await this.assertDateOpen(tx, input.stationId, input.businessDate, input.userRole);

    const fy = await this.financialYear(tx, input.stationId, input.businessDate);
    const no = await this.nextNumber(tx, input.stationId, fy.id, input.voucherType);

    const journal = await tx.journal.create({
      data: {
        stationId: input.stationId,
        financialYearId: fy.id,
        voucherType: input.voucherType,
        voucherNo: no,
        voucherRef: `${PREFIX[input.voucherType]}-${fy.name}-${String(no).padStart(5, '0')}`,
        date: input.date ?? new Date(),
        businessDate: input.businessDate,
        narration: input.narration,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        createdById: input.userId,
        lines: {
          create: lines.map((l) => ({
            stationId: input.stationId,
            accountId: l.accountId,
            debit: P(l.debit),
            credit: P(l.credit),
            narration: l.narration,
            chequeNo: l.chequeNo,
            businessDate: input.businessDate,
          })),
        },
      },
    });

    // Defence in depth: re-check balance from the DB inside the same transaction.
    const agg = await tx.journalLine.aggregate({ where: { journalId: journal.id }, _sum: { debit: true, credit: true } });
    if (!D(agg._sum.debit).equals(D(agg._sum.credit))) throw new BadRequestException('Journal failed balance verification');
    return journal;
  }

  /**
   * Reverse a posted journal with an equal-and-opposite journal (no hard deletes).
   * The reversal is dated on the original business date unless given.
   */
  async reverse(tx: Tx, journalId: string, opts: { userId?: string; userRole?: Role; narration?: string; businessDate?: Date; ignoreLock?: boolean }): Promise<Journal> {
    const orig = await tx.journal.findUnique({ where: { id: journalId }, include: { lines: true } });
    if (!orig) throw new BadRequestException('Journal to reverse not found');
    if (orig.isReversed) throw new BadRequestException(`Journal ${orig.voucherRef} is already reversed`);
    const rev = await this.post(tx, {
      stationId: orig.stationId,
      voucherType: 'REVERSAL',
      businessDate: opts.businessDate ?? orig.businessDate,
      narration: opts.narration ?? `Reversal of ${orig.voucherRef}`,
      sourceType: orig.sourceType ?? undefined,
      sourceId: orig.sourceId ?? undefined,
      userId: opts.userId,
      userRole: opts.userRole,
      ignoreLock: opts.ignoreLock,
      lines: orig.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, narration: l.narration ?? undefined })),
    });
    await tx.journal.update({ where: { id: rev.id }, data: { reversalOfId: orig.id } });
    await tx.journal.update({ where: { id: orig.id }, data: { isReversed: true } });
    return rev;
  }

  /** Reverse every live journal attached to a source document. */
  async reverseSource(tx: Tx, sourceType: string, sourceId: string, opts: { userId?: string; userRole?: Role; narration?: string }) {
    const js = await tx.journal.findMany({ where: { sourceType, sourceId, isReversed: false, voucherType: { not: 'REVERSAL' } } });
    for (const j of js) await this.reverse(tx, j.id, opts);
    return js.length;
  }
}
