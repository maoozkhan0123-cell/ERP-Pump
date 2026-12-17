import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { D, Decimal } from '../common/decimal';

/**
 * Account balances = opening balance (Dr +, Cr −) + Σ(debit − credit) of journal lines.
 * Positive result = debit balance.
 */
@Injectable()
export class BalancesService {
  constructor(private prisma: PrismaService) {}

  async balance(accountId: string, opts: { from?: Date; to?: Date; db?: Tx } = {}): Promise<Decimal> {
    const db = opts.db ?? this.prisma;
    const acct = await db.account.findUniqueOrThrow({ where: { id: accountId } });
    const opening = opts.from ? new Decimal(0) : D(acct.openingBalance).times(acct.openingType === 'DR' ? 1 : -1);
    const where: Prisma.JournalLineWhereInput = { accountId };
    if (opts.from || opts.to) where.businessDate = { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) };
    const agg = await db.journalLine.aggregate({ where, _sum: { debit: true, credit: true } });
    return opening.plus(D(agg._sum.debit)).minus(D(agg._sum.credit));
  }

  /** Closing balance as of a date (inclusive), including the opening balance. */
  async balanceAsOf(accountId: string, asOf: Date, db?: Tx): Promise<Decimal> {
    return this.balance(accountId, { to: asOf, db });
  }

  /** Balances for every ledger of a station up to a date, keyed by account id (one SQL query). */
  async allBalances(stationIds: string[], to?: Date, from?: Date): Promise<Map<string, { debit: Decimal; credit: Decimal }>> {
    const rows = await this.prisma.journalLine.groupBy({
      by: ['accountId'],
      where: {
        stationId: { in: stationIds },
        ...(to || from ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      _sum: { debit: true, credit: true },
    });
    const m = new Map<string, { debit: Decimal; credit: Decimal }>();
    for (const r of rows) m.set(r.accountId, { debit: D(r._sum.debit), credit: D(r._sum.credit) });
    return m;
  }
}
