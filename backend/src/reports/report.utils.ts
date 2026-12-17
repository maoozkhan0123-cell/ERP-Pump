import { NotFoundException } from '@nestjs/common';
import { Account, Prisma } from '@prisma/client';
import { D, Decimal, DecimalLike, liters, money } from '../common/decimal';
import { dmy, ymd } from '../common/dates';
import { ColumnType, ReportColumn, ReportCtx, ReportRow } from './report.types';

const PKT_OFFSET_MS = 5 * 60 * 60000;

// ───────────────────────── formatting ─────────────────────────

/** Money string, 2dp. */
export const fm = (v: DecimalLike): string => money(v).toFixed(2);
/** Quantity string, 3dp. */
export const fq = (v: DecimalLike): string => liters(v).toFixed(3);
/** Business date → DD-MM-YYYY. */
export const fd = (d: Date | null | undefined): string => (d ? dmy(d) : '');
/** Instant → "DD-MM-YYYY HH:mm" in Asia/Karachi. */
export function fdt(d: Date | null | undefined): string {
  if (!d) return '';
  const s = new Date(d.getTime() + PKT_OFFSET_MS).toISOString();
  return `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)} ${s.slice(11, 16)}`;
}
export const periodText = (from: Date, to: Date): string => `From ${dmy(from)} to ${dmy(to)}`;
export const asOfText = (d: Date): string => `As of ${dmy(d)}`;

/** Insert thousands separators into a plain decimal string ("-1234567.50" → "-1,234,567.50"). */
export function thousands(s: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [int, frac] = body.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${grouped}${frac !== undefined ? '.' + frac : ''}`;
}

/** Start/end instants of a business-date range in Asia/Karachi (for timestamp columns). */
export function instantRange(from: Date, to: Date): { gte: Date; lt: Date } {
  return { gte: new Date(from.getTime() - PKT_OFFSET_MS), lt: new Date(to.getTime() + 86400000 - PKT_OFFSET_MS) };
}

export const monthKey = (d: Date): string => ymd(d).slice(0, 7);
export const monthLabel = (d: Date): string => {
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
};

// ───────────────────────── columns ─────────────────────────

export function col(key: string, label: string, type: ColumnType = 'text', align?: ReportColumn['align']): ReportColumn {
  return { key, label, type, align: align ?? (type === 'money' || type === 'qty' ? 'right' : type === 'date' ? 'center' : 'left') };
}

/** Station column, present only in consolidated runs. */
export function stationCols(ctx: ReportCtx): ReportColumn[] {
  return ctx.consolidated ? [col('station', 'Station')] : [];
}
export function stationCode(ctx: ReportCtx, stationId: string): string {
  return ctx.stations.find((s) => s.id === stationId)?.code ?? '';
}

/** Sum a set of columns over non-bold (detail) rows. */
export function sumRows(rows: ReportRow[], keys: string[], kind: Record<string, 'money' | 'qty'>): Record<string, string> {
  const acc: Record<string, Decimal> = {};
  for (const k of keys) acc[k] = new Decimal(0);
  for (const r of rows) {
    if (r._bold) continue;
    for (const k of keys) {
      const v = r[k];
      if (typeof v === 'string' && v !== '') acc[k] = acc[k].plus(D(v));
    }
  }
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = kind[k] === 'qty' ? fq(acc[k]) : fm(acc[k]);
  return out;
}

export const inStations = (ctx: ReportCtx) => ({ in: ctx.stationIds });

// ───────────────────────── accounts ─────────────────────────

/** Signed opening balance (Dr +, Cr −). */
export const signedOpening = (a: Pick<Account, 'openingBalance' | 'openingType'>): Decimal =>
  D(a.openingBalance).times(a.openingType === 'DR' ? 1 : -1);

/** Find an account inside the run's stations, or 404. */
export async function findAccount(ctx: ReportCtx, id: string): Promise<Account> {
  const a = await ctx.prisma.account.findFirst({ where: { id, stationId: inStations(ctx) } });
  if (!a) throw new NotFoundException('Account not found in this station');
  return a;
}

/** The account itself plus every ledger below it (when it is a group). */
export async function ledgerIdsUnder(ctx: ReportCtx, account: Account): Promise<string[]> {
  if (!account.isGroup) return [account.id];
  const all = await ctx.prisma.account.findMany({ where: { stationId: account.stationId }, select: { id: true, parentId: true, isGroup: true } });
  const children = new Map<string, { id: string; isGroup: boolean }[]>();
  for (const a of all) {
    if (!a.parentId) continue;
    const list = children.get(a.parentId) ?? [];
    list.push(a);
    children.set(a.parentId, list);
  }
  const out: string[] = [];
  const stack = [account.id];
  while (stack.length) {
    const id = stack.pop()!;
    for (const c of children.get(id) ?? []) {
      if (c.isGroup) stack.push(c.id);
      else out.push(c.id);
    }
  }
  return out;
}

/** Account ids of a system key in every run station. */
export async function sysAccounts(ctx: ReportCtx, key: string): Promise<Account[]> {
  return ctx.prisma.account.findMany({ where: { stationId: inStations(ctx), systemKey: key } });
}

export interface LedgerEntry {
  date: Date;
  instant: Date;
  voucherRef: string;
  narration: string;
  counter: string;
  sourceType: string | null;
  sourceId: string | null;
  stationId: string;
  debit: Decimal;
  credit: Decimal;
}

/**
 * Ledger for a set of accounts over a period: opening (account opening balances + all lines before `from`),
 * then each line in date order with the counter-account names from the same journal.
 */
export async function ledgerEntries(ctx: ReportCtx, accounts: Account[], from: Date, to: Date): Promise<{ opening: Decimal; entries: LedgerEntry[] }> {
  const ids = accounts.map((a) => a.id);
  let opening = accounts.reduce((s, a) => s.plus(signedOpening(a)), new Decimal(0));
  if (!ids.length) return { opening, entries: [] };
  const pre = await ctx.prisma.journalLine.aggregate({
    where: { accountId: { in: ids }, businessDate: { lt: from } },
    _sum: { debit: true, credit: true },
  });
  opening = opening.plus(D(pre._sum.debit)).minus(D(pre._sum.credit));

  const lines = await ctx.prisma.journalLine.findMany({
    where: { accountId: { in: ids }, businessDate: { gte: from, lte: to } },
    include: {
      journal: {
        select: {
          voucherRef: true, narration: true, date: true, sourceType: true, sourceId: true,
          lines: { select: { accountId: true, account: { select: { name: true } } } },
        },
      },
    },
    orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }, { journal: { voucherRef: 'asc' } }, { id: 'asc' }],
  });
  const idSet = new Set(ids);
  const entries = lines.map((l) => {
    const counter = [...new Set(l.journal.lines.filter((x) => !idSet.has(x.accountId)).map((x) => x.account.name))].join(', ');
    return {
      date: l.businessDate,
      instant: l.journal.date,
      voucherRef: l.journal.voucherRef,
      narration: l.narration || l.journal.narration || '',
      counter,
      sourceType: l.journal.sourceType,
      sourceId: l.journal.sourceId,
      stationId: l.stationId,
      debit: D(l.debit),
      credit: D(l.credit),
    };
  });
  return { opening, entries };
}

/** Balance as "amount + Dr/Cr" pair. */
export const drcr = (bal: Decimal): { balance: string; drcr: string } => ({
  balance: fm(bal.abs()),
  drcr: bal.isZero() ? '' : bal.isPositive() ? 'Dr' : 'Cr',
});

export interface LedgerBalance {
  account: Account;
  debit: Decimal;
  credit: Decimal;
  /** opening + Σdebit − Σcredit (Dr +). */
  balance: Decimal;
}

/**
 * Closing balance of every ledger in the run's stations.
 * `from` omitted → includes account opening balances (point-in-time). `from` given → period movement only.
 */
export async function ledgerBalances(
  ctx: ReportCtx,
  opts: { to: Date; from?: Date; excludeYearClose?: boolean },
): Promise<{ balances: LedgerBalance[]; accounts: Account[] }> {
  const accounts = await ctx.prisma.account.findMany({ where: { stationId: inStations(ctx) }, orderBy: [{ code: 'asc' }] });
  const where: Prisma.JournalLineWhereInput = {
    stationId: inStations(ctx),
    businessDate: { lte: opts.to, ...(opts.from ? { gte: opts.from } : {}) },
    ...(opts.excludeYearClose ? { journal: { voucherType: { not: 'YEAR_CLOSE' } } } : {}),
  };
  const sums = await ctx.prisma.journalLine.groupBy({ by: ['accountId'], where, _sum: { debit: true, credit: true } });
  const byId = new Map(sums.map((s) => [s.accountId, s._sum]));
  const balances: LedgerBalance[] = [];
  for (const a of accounts) {
    if (a.isGroup) continue;
    const s = byId.get(a.id);
    const debit = D(s?.debit);
    const credit = D(s?.credit);
    const opening = opts.from ? new Decimal(0) : signedOpening(a);
    balances.push({ account: a, debit, credit, balance: opening.plus(debit).minus(credit) });
  }
  return { balances, accounts };
}

/** The ancestor group directly below the nature root (e.g. "Current Assets", "Banks"), for grouping. */
export function topGroupOf(account: Account, byId: Map<string, Account>): Account | null {
  let cur: Account | undefined = account.parentId ? byId.get(account.parentId) : undefined;
  if (!cur) return null;
  if (!cur.parentId) return null; // directly under the root
  while (cur && cur.parentId) {
    const parent = byId.get(cur.parentId);
    if (!parent || !parent.parentId) return cur;
    cur = parent;
  }
  return null;
}

export async function nameMap(ids: (string | null | undefined)[], loader: (ids: string[]) => Promise<{ id: string; name: string }[]>): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map();
  return new Map((await loader(uniq)).map((r) => [r.id, r.name]));
}

export function accountNames(ctx: ReportCtx, ids: (string | null | undefined)[]) {
  return nameMap(ids, (x) => ctx.prisma.account.findMany({ where: { id: { in: x } }, select: { id: true, name: true } }));
}
export function productNames(ctx: ReportCtx, ids: (string | null | undefined)[]) {
  return nameMap(ids, (x) => ctx.prisma.product.findMany({ where: { id: { in: x } }, select: { id: true, name: true } }));
}
export function tankNames(ctx: ReportCtx, ids: (string | null | undefined)[]) {
  return nameMap(ids, (x) => ctx.prisma.tank.findMany({ where: { id: { in: x } }, select: { id: true, name: true } }));
}
export function employeeNames(ctx: ReportCtx, ids: (string | null | undefined)[]) {
  return nameMap(ids, (x) => ctx.prisma.employee.findMany({ where: { id: { in: x } }, select: { id: true, name: true } }));
}
export function userNames(ctx: ReportCtx, ids: (string | null | undefined)[]) {
  return nameMap(ids, (x) => ctx.prisma.user.findMany({ where: { id: { in: x } }, select: { id: true, name: true } }));
}
