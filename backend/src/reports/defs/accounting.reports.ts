import { BadRequestException } from '@nestjs/common';
import { Account, AccountNature } from '@prisma/client';
import { D, Decimal } from '../../common/decimal';
import { ymd } from '../../common/dates';
import { SYS } from '../../core/accounts-setup.service';
import { ReportParams } from '../report.params';
import { ReportCtx, ReportDef, ReportFilter, ReportResult, ReportRow } from '../report.types';
import {
  asOfText, col, drcr, fd, findAccount, fm, fq, inStations, LedgerBalance, ledgerBalances, ledgerEntries, ledgerIdsUnder,
  periodText, stationCode, stationCols, sysAccounts, topGroupOf,
} from '../report.utils';

const F = {
  from: { key: 'from', label: 'From', type: 'date' } as ReportFilter,
  to: { key: 'to', label: 'To', type: 'date' } as ReportFilter,
  asOf: { key: 'asOf', label: 'As of', type: 'date' } as ReportFilter,
};

// ───────────────────────── General Ledger ─────────────────────────

async function ledgerReport(ctx: ReportCtx, title: string, account: Account, from: Date, to: Date, enrich: boolean): Promise<ReportResult> {
  const ids = await ledgerIdsUnder(ctx, account);
  const accounts = await ctx.prisma.account.findMany({ where: { id: { in: ids } } });
  const { opening, entries } = await ledgerEntries(ctx, accounts, from, to);

  // Customer statement: add slip / vehicle / liters detail from the source credit sale.
  const detail = new Map<string, string>();
  if (enrich) {
    const csIds = entries.filter((e) => e.sourceType === 'CreditSale' && e.sourceId).map((e) => e.sourceId!);
    if (csIds.length) {
      const sales = await ctx.prisma.creditSale.findMany({ where: { id: { in: [...new Set(csIds)] } } });
      const prod = new Map((await ctx.prisma.product.findMany({ where: { id: { in: sales.map((s) => s.productId) } } })).map((p) => [p.id, p.name]));
      for (const s of sales) {
        detail.set(s.id, `Slip ${s.slipBookNo}/${s.slipNo}${s.vehicleNo ? ' ' + s.vehicleNo : ''} ${fq(s.liters)} L ${prod.get(s.productId) ?? ''} @ ${fm(s.rate)}`);
      }
    }
  }

  let bal = opening;
  const rows: ReportRow[] = [{ _bold: true, date: fd(from), voucherRef: '', narration: 'Opening balance', counter: '', debit: '', credit: '', ...drcr(opening) }];
  let tDr = new Decimal(0);
  let tCr = new Decimal(0);
  for (const e of entries) {
    bal = bal.plus(e.debit).minus(e.credit);
    tDr = tDr.plus(e.debit);
    tCr = tCr.plus(e.credit);
    const extra = e.sourceId ? detail.get(e.sourceId) : undefined;
    rows.push({
      date: fd(e.date),
      voucherRef: e.voucherRef,
      narration: extra ? `${extra}${e.narration ? ' - ' + e.narration : ''}` : e.narration,
      counter: e.counter,
      debit: e.debit.isZero() ? '' : fm(e.debit),
      credit: e.credit.isZero() ? '' : fm(e.credit),
      ...drcr(bal),
    });
  }
  const closing = drcr(bal);
  return {
    title,
    subtitle: `${account.code} ${account.name} | ${periodText(from, to)}`,
    columns: [
      col('date', 'Date', 'date'), col('voucherRef', 'Voucher'), col('narration', 'Narration'), col('counter', 'Account'),
      col('debit', 'Debit', 'money'), col('credit', 'Credit', 'money'), col('balance', 'Balance', 'money'), col('drcr', 'Dr/Cr', 'text', 'center'),
    ],
    rows,
    totals: { narration: 'Closing balance', opening: fm(opening), debit: fm(tDr), credit: fm(tCr), balance: closing.balance, drcr: closing.drcr },
  };
}

const generalLedger: ReportDef = {
  key: 'general-ledger',
  title: 'General Ledger',
  filters: [{ key: 'accountId', label: 'Account', type: 'account', required: true }, F.from, F.to],
  async run(ctx, p) {
    const account = await findAccount(ctx, p.required('accountId', 'Account'));
    return ledgerReport(ctx, 'General Ledger', account, p.from, p.to, false);
  },
};

const customerStatement: ReportDef = {
  key: 'customer-statement',
  title: 'Customer Statement',
  filters: [{ key: 'customerId', label: 'Customer', type: 'customer', required: true }, F.from, F.to],
  async run(ctx, p) {
    const account = await findAccount(ctx, p.str('customerId') ?? p.required('accountId', 'Customer'));
    if (account.type !== 'CUSTOMER') throw new BadRequestException('Selected account is not a customer');
    const r = await ledgerReport(ctx, 'Customer Statement', account, p.from, p.to, true);
    const contact = [account.phone, account.address].filter(Boolean).join(', ');
    if (contact) r.subtitle += ` | ${contact}`;
    return r;
  },
};

// ───────────────────────── Trial Balance ─────────────────────────

interface Merged {
  key: string;
  code: string;
  name: string;
  nature: AccountNature;
  systemKey: string | null;
  group: string;
  groupCode: string;
  balance: Decimal;
}

/** Merge ledger balances across stations by code+name (identical charts in consolidated runs). */
function mergeBalances(balances: LedgerBalance[], accounts: Account[]): Merged[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const m = new Map<string, Merged>();
  for (const b of balances) {
    const a = b.account;
    const key = `${a.code}|${a.name}`;
    const g = topGroupOf(a, byId);
    const cur = m.get(key);
    if (cur) cur.balance = cur.balance.plus(b.balance);
    else {
      m.set(key, {
        key, code: a.code, name: a.name, nature: a.nature, systemKey: a.systemKey,
        group: g?.name ?? 'General', groupCode: g?.code ?? a.code.slice(0, 1), balance: b.balance,
      });
    }
  }
  return [...m.values()].sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
}

const trialBalance: ReportDef = {
  key: 'trial-balance',
  title: 'Trial Balance',
  filters: [F.asOf, { key: 'includeZero', label: 'Include zero balances', type: 'select', options: [{ value: 'false', label: 'No' }, { value: 'true', label: 'Yes' }] }],
  async run(ctx, p) {
    const asOf = p.asOf;
    const includeZero = p.bool('includeZero');
    const { balances, accounts } = await ledgerBalances(ctx, { to: asOf });
    const merged = mergeBalances(balances, accounts);
    const rows: ReportRow[] = [];
    let dr = new Decimal(0);
    let cr = new Decimal(0);
    for (const a of merged) {
      if (a.balance.isZero() && !includeZero) continue;
      const isDr = a.balance.gte(0);
      if (isDr) dr = dr.plus(a.balance);
      else cr = cr.plus(a.balance.abs());
      rows.push({
        code: a.code, account: a.name, group: a.group, nature: a.nature,
        debit: isDr && !a.balance.isZero() ? fm(a.balance) : '',
        credit: !isDr ? fm(a.balance.abs()) : '',
      });
    }
    return {
      title: 'Trial Balance',
      subtitle: asOfText(asOf),
      columns: [col('code', 'Code'), col('account', 'Account'), col('group', 'Group'), col('nature', 'Nature'), col('debit', 'Debit', 'money'), col('credit', 'Credit', 'money')],
      rows,
      totals: { account: 'Total', debit: fm(dr), credit: fm(cr), difference: fm(dr.minus(cr)) },
    };
  },
};

// ───────────────────────── Balance Sheet ─────────────────────────

function sectionRows(items: Merged[], sign: 1 | -1, rows: ReportRow[]): Decimal {
  const groups = new Map<string, { code: string; items: Merged[] }>();
  for (const it of items) {
    const g = groups.get(it.group) ?? { code: it.groupCode, items: [] };
    g.items.push(it);
    groups.set(it.group, g);
  }
  let total = new Decimal(0);
  for (const [name, g] of [...groups.entries()].sort((a, b) => a[1].code.localeCompare(b[1].code, undefined, { numeric: true }))) {
    const amounts = g.items.map((i) => i.balance.times(sign)).filter((v) => !v.isZero());
    if (!amounts.length) continue;
    rows.push({ _bold: true, particulars: name, amount: '' });
    let sub = new Decimal(0);
    for (const it of g.items) {
      const v = it.balance.times(sign);
      if (v.isZero()) continue;
      sub = sub.plus(v);
      rows.push({ particulars: `    ${it.name}`, amount: fm(v) });
    }
    rows.push({ _bold: true, particulars: `Total ${name}`, amount: fm(sub) });
    total = total.plus(sub);
  }
  return total;
}

const balanceSheet: ReportDef = {
  key: 'balance-sheet',
  title: 'Balance Sheet',
  filters: [F.asOf],
  async run(ctx, p) {
    const asOf = p.asOf;
    const { balances, accounts } = await ledgerBalances(ctx, { to: asOf });
    const merged = mergeBalances(balances, accounts);
    const rows: ReportRow[] = [];

    rows.push({ _bold: true, particulars: 'ASSETS', amount: '' });
    const assets = sectionRows(merged.filter((m) => m.nature === 'ASSET'), 1, rows);
    rows.push({ _bold: true, particulars: 'TOTAL ASSETS', amount: fm(assets) });

    rows.push({ _bold: true, particulars: 'LIABILITIES', amount: '' });
    const liab = sectionRows(merged.filter((m) => m.nature === 'LIABILITY'), -1, rows);
    rows.push({ _bold: true, particulars: 'TOTAL LIABILITIES', amount: fm(liab) });

    rows.push({ _bold: true, particulars: 'EQUITY', amount: '' });
    const equity = sectionRows(merged.filter((m) => m.nature === 'EQUITY'), -1, rows);
    // Income − expense not yet closed to Retained Earnings (year close zeroes them).
    const profit = merged.filter((m) => m.nature === 'INCOME' || m.nature === 'EXPENSE').reduce((s, m) => s.minus(m.balance), new Decimal(0));
    rows.push({ particulars: 'Current period profit / (loss)', amount: fm(profit) });
    const totalEquity = equity.plus(profit);
    rows.push({ _bold: true, particulars: 'TOTAL EQUITY', amount: fm(totalEquity) });
    const le = liab.plus(totalEquity);
    rows.push({ _bold: true, particulars: 'TOTAL LIABILITIES & EQUITY', amount: fm(le) });

    return {
      title: 'Balance Sheet',
      subtitle: asOfText(asOf),
      columns: [col('particulars', 'Particulars'), col('amount', 'Amount', 'money')],
      rows,
      totals: { totalAssets: fm(assets), totalLiabilities: fm(liab), totalEquity: fm(totalEquity), totalLiabilitiesEquity: fm(le), profit: fm(profit), difference: fm(assets.minus(le)) },
    };
  },
};

// ───────────────────────── Income Statement ─────────────────────────

const COST_OF_SALES = new Set<string>([SYS.COGS, SYS.SUPPLY_COST]);

const incomeStatement: ReportDef = {
  key: 'income-statement',
  title: 'Income Statement',
  filters: [F.from, F.to],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const { balances, accounts } = await ledgerBalances(ctx, { from, to, excludeYearClose: true });
    const merged = mergeBalances(balances, accounts);
    const rows: ReportRow[] = [];

    rows.push({ _bold: true, particulars: 'REVENUE', amount: '' });
    const revenue = sectionRows(merged.filter((m) => m.nature === 'INCOME'), -1, rows);
    rows.push({ _bold: true, particulars: 'TOTAL REVENUE', amount: fm(revenue) });

    rows.push({ _bold: true, particulars: 'COST OF SALES', amount: '' });
    let cos = new Decimal(0);
    for (const m of merged.filter((x) => x.nature === 'EXPENSE' && x.systemKey && COST_OF_SALES.has(x.systemKey))) {
      if (m.balance.isZero()) continue;
      cos = cos.plus(m.balance);
      rows.push({ particulars: `    ${m.name}`, amount: fm(m.balance) });
    }
    rows.push({ _bold: true, particulars: 'TOTAL COST OF SALES', amount: fm(cos) });
    const gross = revenue.minus(cos);
    rows.push({ _bold: true, particulars: 'GROSS PROFIT', amount: fm(gross) });

    rows.push({ _bold: true, particulars: 'EXPENSES', amount: '' });
    const expenses = sectionRows(merged.filter((m) => m.nature === 'EXPENSE' && !(m.systemKey && COST_OF_SALES.has(m.systemKey))), 1, rows);
    rows.push({ _bold: true, particulars: 'TOTAL EXPENSES', amount: fm(expenses) });
    const net = gross.minus(expenses);
    rows.push({ _bold: true, particulars: net.gte(0) ? 'NET PROFIT' : 'NET LOSS', amount: fm(net) });

    return {
      title: 'Income Statement',
      subtitle: periodText(from, to),
      columns: [col('particulars', 'Particulars'), col('amount', 'Amount', 'money')],
      rows,
      totals: { revenue: fm(revenue), costOfSales: fm(cos), grossProfit: fm(gross), expenses: fm(expenses), netProfit: fm(net) },
    };
  },
};

// ───────────────────────── Customer Aging ─────────────────────────

const customerAging: ReportDef = {
  key: 'customer-aging',
  title: 'Customer Aging',
  filters: [F.asOf],
  async run(ctx, p) {
    const asOf = p.asOf;
    const customers = await ctx.prisma.account.findMany({ where: { stationId: inStations(ctx), type: 'CUSTOMER', isGroup: false }, orderBy: { name: 'asc' } });
    const ids = customers.map((c) => c.id);
    const daily = ids.length
      ? await ctx.prisma.journalLine.groupBy({
          by: ['accountId', 'businessDate'],
          where: { accountId: { in: ids }, businessDate: { lte: asOf } },
          _sum: { debit: true, credit: true },
          orderBy: [{ accountId: 'asc' }, { businessDate: 'asc' }],
        })
      : [];
    const byAcct = new Map<string, typeof daily>();
    for (const d of daily) {
      const l = byAcct.get(d.accountId) ?? [];
      l.push(d);
      byAcct.set(d.accountId, l);
    }
    const B = ['b0', 'b31', 'b61', 'b91'] as const;
    const rows: ReportRow[] = [];
    const tot = { balance: new Decimal(0), b0: new Decimal(0), b31: new Decimal(0), b61: new Decimal(0), b91: new Decimal(0), advance: new Decimal(0) };
    for (const c of customers) {
      // FIFO: credits settle the oldest debits first.
      const debits: { date: Date; amt: Decimal }[] = [];
      let credits = new Decimal(0);
      const ob = D(c.openingBalance);
      if (ob.gt(0)) {
        if (c.openingType === 'DR') debits.push({ date: new Date(Date.UTC(c.createdAt.getUTCFullYear(), c.createdAt.getUTCMonth(), c.createdAt.getUTCDate())), amt: ob });
        else credits = credits.plus(ob);
      }
      for (const d of byAcct.get(c.id) ?? []) {
        if (D(d._sum.debit).gt(0)) debits.push({ date: d.businessDate, amt: D(d._sum.debit) });
        credits = credits.plus(D(d._sum.credit));
      }
      debits.sort((a, b) => a.date.getTime() - b.date.getTime());
      const totalDr = debits.reduce((s, x) => s.plus(x.amt), new Decimal(0));
      const balance = totalDr.minus(credits);
      if (balance.isZero()) continue;
      const b = { b0: new Decimal(0), b31: new Decimal(0), b61: new Decimal(0), b91: new Decimal(0) };
      let remainingCr = credits;
      for (const x of debits) {
        let open = x.amt;
        if (remainingCr.gt(0)) {
          const used = Decimal.min(open, remainingCr);
          open = open.minus(used);
          remainingCr = remainingCr.minus(used);
        }
        if (open.isZero()) continue;
        const days = Math.round((asOf.getTime() - x.date.getTime()) / 86400000);
        const k = days <= 30 ? 'b0' : days <= 60 ? 'b31' : days <= 90 ? 'b61' : 'b91';
        b[k] = b[k].plus(open);
      }
      const advance = balance.lt(0) ? balance.abs() : new Decimal(0);
      tot.balance = tot.balance.plus(balance);
      tot.advance = tot.advance.plus(advance);
      for (const k of B) tot[k] = tot[k].plus(b[k]);
      rows.push({
        ...(ctx.consolidated ? { station: stationCode(ctx, c.stationId) } : {}),
        code: c.code, customer: c.name, phone: c.phone ?? '', creditLimit: c.creditLimit ? fm(c.creditLimit) : '',
        balance: fm(balance), b0: fm(b.b0), b31: fm(b.b31), b61: fm(b.b61), b91: fm(b.b91), advance: fm(advance),
      });
    }
    return {
      title: 'Customer Aging',
      subtitle: asOfText(asOf),
      columns: [
        ...stationCols(ctx), col('code', 'Code'), col('customer', 'Customer'), col('phone', 'Phone'), col('creditLimit', 'Credit Limit', 'money'),
        col('balance', 'Balance', 'money'), col('b0', '0-30', 'money'), col('b31', '31-60', 'money'), col('b61', '61-90', 'money'),
        col('b91', '90+', 'money'), col('advance', 'Advance', 'money'),
      ],
      rows,
      totals: { customer: 'Total', balance: fm(tot.balance), b0: fm(tot.b0), b31: fm(tot.b31), b61: fm(tot.b61), b91: fm(tot.b91), advance: fm(tot.advance) },
    };
  },
};

// ───────────────────────── Cash book / daily cash ─────────────────────────

async function cashAccounts(ctx: ReportCtx, p: ReportParams): Promise<Account[]> {
  const id = p.str('accountId');
  if (id) {
    const a = await findAccount(ctx, id);
    const ids = await ledgerIdsUnder(ctx, a);
    return ctx.prisma.account.findMany({ where: { id: { in: ids } } });
  }
  return sysAccounts(ctx, SYS.CASH_IN_HAND);
}

const cashBook: ReportDef = {
  key: 'cash-book',
  title: 'Cash Book',
  filters: [F.from, F.to, { key: 'accountId', label: 'Cash / Bank account (default Cash in Hand)', type: 'account' }],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const accounts = await cashAccounts(ctx, p);
    const { opening, entries } = await ledgerEntries(ctx, accounts, from, to);
    const rows: ReportRow[] = [];
    let bal = opening;
    rows.push({ _bold: true, date: fd(from), voucherRef: '', particulars: 'Opening balance', receipt: '', payment: '', balance: fm(bal) });
    let tR = new Decimal(0);
    let tP = new Decimal(0);
    let i = 0;
    while (i < entries.length) {
      const day = ymd(entries[i].date);
      let dR = new Decimal(0);
      let dP = new Decimal(0);
      while (i < entries.length && ymd(entries[i].date) === day) {
        const e = entries[i++];
        bal = bal.plus(e.debit).minus(e.credit);
        dR = dR.plus(e.debit);
        dP = dP.plus(e.credit);
        rows.push({
          ...(ctx.consolidated ? { station: stationCode(ctx, e.stationId) } : {}),
          date: fd(e.date), voucherRef: e.voucherRef,
          particulars: [e.counter, e.narration].filter(Boolean).join(' - '),
          receipt: e.debit.isZero() ? '' : fm(e.debit), payment: e.credit.isZero() ? '' : fm(e.credit), balance: fm(bal),
        });
      }
      tR = tR.plus(dR);
      tP = tP.plus(dP);
      rows.push({ _bold: true, date: '', voucherRef: '', particulars: `Day total ${fd(new Date(day))}`, receipt: fm(dR), payment: fm(dP), balance: fm(bal) });
    }
    return {
      title: 'Cash Book',
      subtitle: `${accounts.length === 1 ? accounts[0].name : ctx.consolidated ? 'Cash in Hand (all stations)' : 'Cash accounts'} | ${periodText(from, to)}`,
      columns: [...stationCols(ctx), col('date', 'Date', 'date'), col('voucherRef', 'Voucher'), col('particulars', 'Particulars'), col('receipt', 'Receipts', 'money'), col('payment', 'Payments', 'money'), col('balance', 'Balance', 'money')],
      rows,
      totals: { particulars: 'Closing balance', opening: fm(opening), receipt: fm(tR), payment: fm(tP), balance: fm(bal) },
    };
  },
};

const DENOMS = ['5000', '1000', '500', '100', '50', '20', '10'];

const dailyCash: ReportDef = {
  key: 'daily-cash',
  title: 'Daily Cash Report',
  filters: [{ key: 'date', label: 'Date', type: 'date' }],
  async run(ctx, p) {
    const date = p.date('date') ?? p.date('from') ?? p.asOf;
    const accounts = await sysAccounts(ctx, SYS.CASH_IN_HAND);
    const { opening, entries } = await ledgerEntries(ctx, accounts, date, date);
    const rows: ReportRow[] = [{ _bold: true, voucherRef: '', particulars: 'Opening cash in hand', receipt: '', payment: '', balance: fm(opening) }];
    let bal = opening;
    let tR = new Decimal(0);
    let tP = new Decimal(0);
    for (const e of entries) {
      bal = bal.plus(e.debit).minus(e.credit);
      tR = tR.plus(e.debit);
      tP = tP.plus(e.credit);
      rows.push({
        ...(ctx.consolidated ? { station: stationCode(ctx, e.stationId) } : {}),
        voucherRef: e.voucherRef, particulars: [e.counter, e.narration].filter(Boolean).join(' - '),
        receipt: e.debit.isZero() ? '' : fm(e.debit), payment: e.credit.isZero() ? '' : fm(e.credit), balance: fm(bal),
      });
    }
    rows.push({ _bold: true, voucherRef: '', particulars: 'Total receipts / payments - closing cash', receipt: fm(tR), payment: fm(tP), balance: fm(bal) });

    // Denomination counts recorded for this date (end-of-day and per shift).
    const denoms = await ctx.prisma.denomination.findMany({
      where: { stationId: inStations(ctx), businessDate: date },
      include: { shift: { include: { template: true } } },
      orderBy: { createdAt: 'asc' },
    });
    for (const d of denoms) {
      const label = d.shift ? `Denomination - ${d.shift.template.name} shift (${d.shift.docNo})` : 'Denomination - day-end count';
      rows.push({ _bold: true, ...(ctx.consolidated ? { station: stationCode(ctx, d.stationId) } : {}), voucherRef: '', particulars: label, receipt: '', payment: '', balance: '' });
      const counts = (d.counts ?? {}) as Record<string, unknown>;
      for (const note of DENOMS) {
        const n = D(counts[note] as string | number | undefined);
        if (n.isZero()) continue;
        rows.push({ voucherRef: '', particulars: `Rs ${note} x ${n.toString()}`, receipt: '', payment: '', balance: fm(n.times(note)) });
      }
      const coins = D(counts['coins'] as string | number | undefined);
      if (!coins.isZero()) rows.push({ voucherRef: '', particulars: 'Coins / loose', receipt: '', payment: '', balance: fm(coins) });
      rows.push({ voucherRef: '', particulars: 'Counted total', receipt: '', payment: '', balance: fm(d.total) });
      rows.push({ voucherRef: '', particulars: 'System cash', receipt: '', payment: '', balance: fm(d.systemCash) });
      rows.push({ _bold: true, voucherRef: '', particulars: D(d.difference).gte(0) ? 'Excess' : 'Short', receipt: '', payment: '', balance: fm(d.difference) });
    }

    return {
      title: 'Daily Cash Report',
      subtitle: `Cash in Hand | ${fd(date)}`,
      columns: [...stationCols(ctx), col('voucherRef', 'Voucher'), col('particulars', 'Particulars'), col('receipt', 'Receipts', 'money'), col('payment', 'Payments', 'money'), col('balance', 'Balance', 'money')],
      rows,
      totals: { particulars: 'Closing cash in hand', opening: fm(opening), receipt: fm(tR), payment: fm(tP), balance: fm(bal) },
    };
  },
};

export const accountingReports: ReportDef[] = [
  generalLedger, trialBalance, balanceSheet, incomeStatement, customerAging, customerStatement, cashBook, dailyCash,
];
