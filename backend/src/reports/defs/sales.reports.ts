import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { D, Decimal } from '../../common/decimal';
import { ymd } from '../../common/dates';
import { ReportCtx, ReportDef, ReportFilter, ReportRow } from '../report.types';
import {
  accountNames, col, fd, fdt, fm, fq, inStations, instantRange, monthKey, monthLabel, periodText, productNames, stationCode, stationCols, sumRows, tankNames,
} from '../report.utils';

const F = {
  from: { key: 'from', label: 'From', type: 'date' } as ReportFilter,
  to: { key: 'to', label: 'To', type: 'date' } as ReportFilter,
  product: { key: 'productId', label: 'Product', type: 'product' } as ReportFilter,
  customer: { key: 'customerId', label: 'Customer', type: 'customer' } as ReportFilter,
  shift: { key: 'shiftId', label: 'Shift', type: 'shift' } as ReportFilter,
  employee: { key: 'employeeId', label: 'Nozzle man', type: 'employee' } as ReportFilter,
};

const stCell = (ctx: ReportCtx, stationId: string) => (ctx.consolidated ? { station: stationCode(ctx, stationId) } : {});
const zero = () => new Decimal(0);

// ───────────────────────── Sales (grouped) ─────────────────────────

type SalesField = 'meterL' | 'testL' | 'meterAmt' | 'creditL' | 'creditAmt' | 'cardAmt' | 'directL' | 'directAmt' | 'lubeAmt';
const SALES_FIELDS: SalesField[] = ['meterL', 'testL', 'meterAmt', 'creditL', 'creditAmt', 'cardAmt', 'directL', 'directAmt', 'lubeAmt'];

const sales: ReportDef = {
  key: 'sales',
  title: 'Sales Report',
  filters: [
    F.from, F.to,
    {
      key: 'groupBy', label: 'Group by', type: 'select',
      options: [{ value: 'day', label: 'Day' }, { value: 'product', label: 'Product' }, { value: 'month', label: 'Month' }, { value: 'shift', label: 'Shift' }],
    },
  ],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const groupBy = p.str('groupBy') ?? 'day';
    if (!['day', 'product', 'month', 'shift'].includes(groupBy)) throw new BadRequestException('groupBy must be day, product, month or shift');
    const range = { gte: from, lte: to };
    const stations = inStations(ctx);

    const groups = new Map<string, { label: string; sort: string; v: Record<SalesField, Decimal> }>();
    const add = (key: string, label: string, sort: string, field: SalesField, value: Prisma.Decimal | Decimal | string) => {
      let g = groups.get(key);
      if (!g) {
        g = { label, sort, v: Object.fromEntries(SALES_FIELDS.map((f) => [f, zero()])) as Record<SalesField, Decimal> };
        groups.set(key, g);
      }
      g.v[field] = g.v[field].plus(D(value));
    };

    const shifts = await ctx.prisma.shift.findMany({ where: { stationId: stations, businessDate: range }, include: { template: true } });
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const products = await ctx.prisma.product.findMany({ where: { stationId: stations } });
    const productById = new Map(products.map((x) => [x.id, x]));

    const keyOf = (date: Date, productId: string | null, shiftId: string | null): [string, string, string] => {
      if (groupBy === 'day') return [ymd(date), fd(date), ymd(date)];
      if (groupBy === 'month') return [monthKey(date), monthLabel(date), monthKey(date)];
      if (groupBy === 'product') {
        if (!productId) return ['~unallocated', 'Collections / discounts (not product-wise)', 'zzz'];
        const pr = productById.get(productId);
        return [productId, pr?.name ?? '', `${pr?.category === 'FUEL' ? 0 : 1}${pr?.name ?? ''}`];
      }
      const s = shiftId ? shiftById.get(shiftId) : undefined;
      if (!s) return [`~noshift-${ymd(date)}`, `${fd(date)} - not linked to a shift`, `${ymd(date)}~`];
      return [s.id, `${fd(s.businessDate)} ${s.template.name} (${s.docNo})`, `${ymd(s.businessDate)}-${String(s.template.sequence).padStart(3, '0')}`];
    };

    const readings = await ctx.prisma.nozzleReading.findMany({
      where: { stationId: stations, shift: { businessDate: range } },
      select: { shiftId: true, salesLiters: true, testLiters: true, amount: true, nozzle: { select: { productId: true } }, shift: { select: { businessDate: true } } },
    });
    for (const r of readings) {
      const [k, l, s] = keyOf(r.shift.businessDate, r.nozzle.productId, r.shiftId);
      add(k, l, s, 'meterL', r.salesLiters);
      add(k, l, s, 'testL', r.testLiters);
      add(k, l, s, 'meterAmt', r.amount);
    }
    const credits = await ctx.prisma.creditSale.findMany({ where: { stationId: stations, status: 'POSTED', businessDate: range } });
    for (const c of credits) {
      const [k, l, s] = keyOf(c.businessDate, c.productId, c.shiftId);
      add(k, l, s, 'creditL', c.liters);
      add(k, l, s, 'creditAmt', c.amount);
    }
    const cols = await ctx.prisma.collection.findMany({ where: { stationId: stations, status: 'POSTED', businessDate: range, type: { in: ['CARD', 'BANK'] } } });
    for (const c of cols) {
      const [k, l, s] = keyOf(c.businessDate, null, c.shiftId);
      add(k, l, s, 'cardAmt', c.amount);
    }
    const directs = await ctx.prisma.directSale.findMany({ where: { stationId: stations, status: 'POSTED', businessDate: range } });
    for (const d of directs) {
      const [k, l, s] = keyOf(d.businessDate, d.productId, d.shiftId);
      add(k, l, s, 'directL', d.liters);
      add(k, l, s, 'directAmt', d.amount);
    }
    const lubes = await ctx.prisma.lubeSale.findMany({ where: { stationId: stations, status: 'POSTED', businessDate: range }, include: { lines: true } });
    for (const ls of lubes) {
      if (groupBy === 'product') {
        for (const line of ls.lines) {
          const [k, l, s] = keyOf(ls.businessDate, line.productId, ls.shiftId);
          add(k, l, s, 'lubeAmt', line.amount);
        }
        if (D(ls.discount).gt(0)) {
          const [k, l, s] = keyOf(ls.businessDate, null, ls.shiftId);
          add(k, l, s, 'lubeAmt', D(ls.discount).neg());
        }
      } else {
        const [k, l, s] = keyOf(ls.businessDate, null, ls.shiftId);
        add(k, l, s, 'lubeAmt', ls.total);
      }
    }

    const rows: ReportRow[] = [...groups.values()]
      .sort((a, b) => a.sort.localeCompare(b.sort))
      .map((g) => {
        const v = g.v;
        // Cash = meter value not covered by credit slips or card/bank collections.
        const cash = v.meterAmt.minus(v.creditAmt).minus(v.cardAmt);
        return {
          group: g.label, meterL: fq(v.meterL), testL: fq(v.testL), meterAmt: fm(v.meterAmt), creditL: fq(v.creditL), creditAmt: fm(v.creditAmt), cardAmt: fm(v.cardAmt),
          cashAmt: fm(cash), directL: fq(v.directL), directAmt: fm(v.directAmt), lubeAmt: fm(v.lubeAmt), totalAmt: fm(v.meterAmt.plus(v.directAmt).plus(v.lubeAmt)),
        };
      });
    const kinds = { meterL: 'qty', testL: 'qty', creditL: 'qty', directL: 'qty', meterAmt: 'money', creditAmt: 'money', cardAmt: 'money', cashAmt: 'money', directAmt: 'money', lubeAmt: 'money', totalAmt: 'money' } as const;
    return {
      title: 'Sales Report',
      subtitle: `${periodText(from, to)} | Grouped by ${groupBy}`,
      columns: [
        col('group', groupBy === 'product' ? 'Product' : groupBy === 'shift' ? 'Shift' : groupBy === 'month' ? 'Month' : 'Date'),
        col('meterL', 'Meter Ltr', 'qty'), col('testL', 'Test Ltr', 'qty'), col('meterAmt', 'Meter Amount', 'money'), col('creditL', 'Credit Ltr', 'qty'), col('creditAmt', 'Credit', 'money'),
        col('cardAmt', 'Card/Bank', 'money'), col('cashAmt', 'Cash', 'money'), col('directL', 'D.Sale Ltr', 'qty'), col('directAmt', 'D.Sale Amt', 'money'),
        col('lubeAmt', 'Lubricants', 'money'), col('totalAmt', 'Total Sales', 'money'),
      ],
      rows,
      totals: { group: 'Total', ...sumRows(rows, Object.keys(kinds), kinds) },
    };
  },
};

// ───────────────────────── Shift report ─────────────────────────

async function shiftCollections(ctx: ReportCtx, shiftIds: string[]) {
  const credit = new Map<string, Decimal>();
  const card = new Map<string, Decimal>();
  const cashSale = new Map<string, Decimal>();
  if (!shiftIds.length) return { credit, card, cashSale };
  const cs = await ctx.prisma.creditSale.groupBy({ by: ['shiftId'], where: { shiftId: { in: shiftIds }, status: 'POSTED' }, _sum: { amount: true } });
  for (const r of cs) if (r.shiftId) credit.set(r.shiftId, D(r._sum.amount));
  const cl = await ctx.prisma.collection.groupBy({ by: ['shiftId', 'type'], where: { shiftId: { in: shiftIds }, status: 'POSTED' }, _sum: { amount: true } });
  for (const r of cl) {
    if (!r.shiftId) continue;
    const m = r.type === 'CASH_SALE' ? cashSale : card;
    m.set(r.shiftId, (m.get(r.shiftId) ?? zero()).plus(D(r._sum.amount)));
  }
  return { credit, card, cashSale };
}

const shiftReport: ReportDef = {
  key: 'shift',
  title: 'Shift Report',
  filters: [F.from, F.to, F.shift],
  async run(ctx, p) {
    const shiftId = p.str('shiftId');
    const from = p.from;
    const to = p.to;
    const shifts = await ctx.prisma.shift.findMany({
      where: { stationId: inStations(ctx), ...(shiftId ? { id: shiftId } : { businessDate: { gte: from, lte: to } }) },
      include: {
        template: true,
        readings: { include: { nozzle: { include: { product: true, tank: true } }, employee: true }, orderBy: [{ segmentNo: 'asc' }] },
      },
      orderBy: [{ businessDate: 'asc' }, { template: { sequence: 'asc' } }],
    });
    if (shiftId && !shifts.length) throw new BadRequestException('Shift not found in this station');
    const coll = await shiftCollections(ctx, shifts.map((s) => s.id));
    const emp = new Map((await ctx.prisma.employee.findMany({ where: { id: { in: shifts.map((s) => s.chargedEmployeeId).filter((x): x is string => !!x) } } })).map((e) => [e.id, e.name]));

    const rows: ReportRow[] = [];
    let tL = zero();
    let tAmt = zero();
    let tCredit = zero();
    let tCard = zero();
    let tCashSale = zero();
    let tShort = zero();
    for (const s of shifts) {
      rows.push({
        _bold: true, ...stCell(ctx, s.stationId), unit: '', product: `${s.template.name} - ${fd(s.businessDate)}`,
        nozzleMan: `${s.docNo} | ${s.status}${s.closedAt ? ' ' + fdt(s.closedAt) : ''}`,
      });
      const readings = [...s.readings].sort((a, b) => a.nozzle.unitNo - b.nozzle.unitNo || a.segmentNo - b.segmentNo);
      let sL = zero();
      let sAmt = zero();
      for (const r of readings) {
        sL = sL.plus(D(r.salesLiters));
        sAmt = sAmt.plus(D(r.amount));
        rows.push({
          ...stCell(ctx, s.stationId), unit: `${r.nozzle.unitNo}${r.segmentNo > 1 ? '/' + r.segmentNo : ''}`, product: r.nozzle.product.name, nozzleMan: r.employee?.name ?? '',
          opening: fq(r.openingMeter), closing: r.closingMeter != null ? fq(r.closingMeter) : '', test: fq(r.testLiters), liters: fq(r.salesLiters), rate: fm(r.rate), amount: fm(r.amount),
        });
      }
      const credit = coll.credit.get(s.id) ?? zero();
      const card = coll.card.get(s.id) ?? zero();
      const cashSale = coll.cashSale.get(s.id) ?? zero();
      const closed = s.status === 'CLOSED';
      const meterValue = closed && s.meterValue != null ? D(s.meterValue) : sAmt;
      const expected = closed && s.cashExpected != null ? D(s.cashExpected) : meterValue.minus(credit).minus(card).minus(cashSale);
      const summary: [string, string][] = [
        ['Meter sales', fm(meterValue)],
        ['Credit sales', fm(closed && s.creditValue != null ? s.creditValue : credit)],
        ['Card / bank', fm(closed && s.cardBankValue != null ? s.cardBankValue : card)],
        ['Cash sale collections', fm(closed && s.directValue != null ? s.directValue : cashSale)],
        ['Cash expected', fm(expected)],
      ];
      if (closed) {
        summary.push(['Cash counted', fm(s.cashCounted)]);
        const se = D(s.shortExcess);
        tShort = tShort.plus(se);
        const charged = s.chargedEmployeeId ? ` (charged to ${emp.get(s.chargedEmployeeId) ?? 'employee'})` : '';
        summary.push([`${se.lt(0) ? 'Short' : 'Excess'}${charged}`, fm(se)]);
      }
      rows.push({ _bold: true, ...stCell(ctx, s.stationId), unit: '', product: 'Shift total', liters: fq(sL), amount: fm(sAmt) });
      for (const [label, value] of summary) rows.push({ ...stCell(ctx, s.stationId), unit: '', product: label, amount: value });
      tL = tL.plus(sL);
      tAmt = tAmt.plus(sAmt);
      tCredit = tCredit.plus(credit);
      tCard = tCard.plus(card);
      tCashSale = tCashSale.plus(cashSale);
    }
    return {
      title: 'Shift Report',
      subtitle: shiftId && shifts[0] ? `${shifts[0].template.name} ${fd(shifts[0].businessDate)} (${shifts[0].docNo})` : periodText(from, to),
      columns: [
        ...stationCols(ctx), col('unit', 'Unit'), col('product', 'Product'), col('nozzleMan', 'Nozzle Man'), col('opening', 'M.Opening', 'qty'), col('closing', 'M.Closing', 'qty'),
        col('test', 'Test', 'qty'), col('liters', 'Sales Ltr', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'),
      ],
      rows,
      totals: { product: 'Total', liters: fq(tL), amount: fm(tAmt), credit: fm(tCredit), cardBank: fm(tCard), cashSale: fm(tCashSale), shortExcess: fm(tShort) },
    };
  },
};

// ───────────────────────── Nozzle man performance ─────────────────────────

const nozzleMan: ReportDef = {
  key: 'nozzle-man',
  title: 'Nozzle Man Performance & Shortage',
  filters: [F.from, F.to, F.employee],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const employeeId = p.str('employeeId');
    const range = { gte: from, lte: to };
    const readings = await ctx.prisma.nozzleReading.findMany({
      where: { stationId: inStations(ctx), shift: { businessDate: range }, ...(employeeId ? { employeeId } : {}) },
      select: { shiftId: true, employeeId: true, salesLiters: true, testLiters: true, amount: true },
    });
    const shifts = await ctx.prisma.shift.findMany({
      where: { stationId: inStations(ctx), businessDate: range, status: 'CLOSED', chargedEmployeeId: employeeId ? employeeId : { not: null } },
      select: { chargedEmployeeId: true, shortExcess: true },
    });
    const employees = await ctx.prisma.employee.findMany({ where: { stationId: inStations(ctx), ...(employeeId ? { id: employeeId } : {}) }, orderBy: { name: 'asc' } });

    interface Agg { shifts: Set<string>; liters: Decimal; test: Decimal; amount: Decimal; short: Decimal; excess: Decimal }
    const agg = new Map<string, Agg>();
    const get = (id: string) => {
      let a = agg.get(id);
      if (!a) {
        a = { shifts: new Set(), liters: zero(), test: zero(), amount: zero(), short: zero(), excess: zero() };
        agg.set(id, a);
      }
      return a;
    };
    for (const r of readings) {
      const a = get(r.employeeId ?? '~');
      a.shifts.add(r.shiftId);
      a.liters = a.liters.plus(D(r.salesLiters));
      a.test = a.test.plus(D(r.testLiters));
      a.amount = a.amount.plus(D(r.amount));
    }
    for (const s of shifts) {
      if (!s.chargedEmployeeId) continue;
      const a = get(s.chargedEmployeeId);
      const se = D(s.shortExcess);
      if (se.lt(0)) a.short = a.short.plus(se.abs());
      else a.excess = a.excess.plus(se);
    }
    // employee ledger balances (advances + shortages charged) as of period end
    const accIds = employees.map((e) => e.accountId);
    const bal = new Map<string, Decimal>();
    if (accIds.length) {
      const sums = await ctx.prisma.journalLine.groupBy({ by: ['accountId'], where: { accountId: { in: accIds }, businessDate: { lte: to } }, _sum: { debit: true, credit: true } });
      for (const s of sums) bal.set(s.accountId, D(s._sum.debit).minus(D(s._sum.credit)));
    }
    const accts = new Map((await ctx.prisma.account.findMany({ where: { id: { in: accIds } } })).map((a) => [a.id, a]));

    const rows: ReportRow[] = [];
    for (const e of employees) {
      const a = agg.get(e.id);
      if (!a && !employeeId && !e.active) continue;
      const acct = accts.get(e.accountId);
      const opening = acct ? D(acct.openingBalance).times(acct.openingType === 'DR' ? 1 : -1) : zero();
      const b = opening.plus(bal.get(e.accountId) ?? zero());
      rows.push({
        ...stCell(ctx, e.stationId), employee: e.name, designation: e.designation, shifts: String(a?.shifts.size ?? 0), liters: fq(a?.liters ?? 0), test: fq(a?.test ?? 0),
        amount: fm(a?.amount ?? 0), short: fm(a?.short ?? 0), excess: fm(a?.excess ?? 0), net: fm((a?.excess ?? zero()).minus(a?.short ?? zero())), balance: fm(b),
      });
    }
    const un = agg.get('~');
    if (un) {
      rows.push({ employee: 'Unassigned nozzles', designation: '', shifts: String(un.shifts.size), liters: fq(un.liters), test: fq(un.test), amount: fm(un.amount), short: fm(0), excess: fm(0), net: fm(0), balance: '' });
    }
    const kinds = { liters: 'qty', test: 'qty', amount: 'money', short: 'money', excess: 'money', net: 'money' } as const;
    return {
      title: 'Nozzle Man Performance & Shortage',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('employee', 'Nozzle Man'), col('designation', 'Designation'), col('shifts', 'Shifts', 'text', 'right'), col('liters', 'Liters', 'qty'),
        col('test', 'Test Ltr', 'qty'), col('amount', 'Amount', 'money'), col('short', 'Short Charged', 'money'), col('excess', 'Excess', 'money'), col('net', 'Net +/-', 'money'),
        col('balance', 'A/c Balance (Dr)', 'money'),
      ],
      rows,
      totals: { employee: 'Total', ...sumRows(rows, Object.keys(kinds), kinds) },
    };
  },
};

// ───────────────────────── Meter reading ─────────────────────────

const meterReading: ReportDef = {
  key: 'meter-reading',
  title: 'Meter Reading Report',
  filters: [F.from, F.to, F.shift, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const shiftId = p.str('shiftId');
    const productId = p.str('productId');
    const readings = await ctx.prisma.nozzleReading.findMany({
      where: {
        stationId: inStations(ctx),
        ...(shiftId ? { shiftId } : { shift: { businessDate: { gte: from, lte: to } } }),
        ...(productId ? { nozzle: { productId } } : {}),
      },
      include: { shift: { include: { template: true } }, nozzle: { include: { product: true, tank: true } }, employee: true },
    });
    readings.sort(
      (a, b) =>
        a.shift.businessDate.getTime() - b.shift.businessDate.getTime() ||
        a.shift.template.sequence - b.shift.template.sequence ||
        a.nozzle.product.name.localeCompare(b.nozzle.product.name) ||
        a.nozzle.unitNo - b.nozzle.unitNo ||
        a.segmentNo - b.segmentNo,
    );
    const rows: ReportRow[] = [];
    let i = 0;
    while (i < readings.length) {
      const sh = readings[i].shift;
      const prodId = readings[i].nozzle.productId;
      let gL = zero();
      let gA = zero();
      let pname = '';
      while (i < readings.length && readings[i].shiftId === sh.id && readings[i].nozzle.productId === prodId) {
        const r = readings[i++];
        pname = r.nozzle.product.name;
        gL = gL.plus(D(r.salesLiters));
        gA = gA.plus(D(r.amount));
        rows.push({
          ...stCell(ctx, r.stationId), date: fd(sh.businessDate), shift: `${sh.template.name} (${sh.docNo})`, unit: String(r.nozzle.unitNo) + (r.segmentNo > 1 ? `/${r.segmentNo}` : ''),
          product: r.nozzle.product.name, nozzleMan: r.employee?.name ?? '', opening: fq(r.openingMeter), closing: r.closingMeter != null ? fq(r.closingMeter) : '',
          test: fq(r.testLiters), liters: fq(r.salesLiters), rate: fm(r.rate), amount: fm(r.amount), tank: r.nozzle.tank.name,
        });
      }
      rows.push({ _bold: true, date: '', shift: '', unit: '', product: `${pname} subtotal`, liters: fq(gL), amount: fm(gA) });
    }
    return {
      title: 'Meter Reading Report',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('shift', 'Shift'), col('unit', 'Unit'), col('product', 'Product'), col('nozzleMan', 'Nozzle Man'),
        col('opening', 'M.Opening', 'qty'), col('closing', 'M.Closing', 'qty'), col('test', 'Test', 'qty'), col('liters', 'Sales L', 'qty'), col('rate', 'Rate', 'money'),
        col('amount', 'Amount', 'money'), col('tank', 'Tank'),
      ],
      rows,
      totals: { product: 'Total', ...sumRows(rows, ['test', 'liters', 'amount'], { test: 'qty', liters: 'qty', amount: 'money' }) },
    };
  },
};

// ───────────────────────── Missing slips ─────────────────────────

/** Gaps in slip numbers per slip book (min..max of POSTED credit sales). */
export function findGaps(nums: number[]): { from: number; to: number }[] {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const gaps: { from: number; to: number }[] = [];
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] > 1) gaps.push({ from: sorted[i - 1] + 1, to: sorted[i] - 1 });
  return gaps;
}

const missingSlips: ReportDef = {
  key: 'missing-slips',
  title: 'Missing Slip No',
  filters: [{ key: 'slipBookNo', label: 'Slip book no', type: 'text' }, F.from, F.to],
  async run(ctx, p) {
    const book = p.str('slipBookNo');
    const from = p.date('from');
    const to = p.date('to');
    const where: Prisma.CreditSaleWhereInput = {
      stationId: inStations(ctx), status: 'POSTED', ...(book ? { slipBookNo: book } : {}),
      ...(from || to ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    };
    const sales = await ctx.prisma.creditSale.findMany({ where, select: { stationId: true, slipBookNo: true, slipNo: true } });
    const books = new Map<string, { stationId: string; book: string; nums: number[] }>();
    for (const s of sales) {
      const k = `${s.stationId}|${s.slipBookNo}`;
      const b = books.get(k) ?? { stationId: s.stationId, book: s.slipBookNo, nums: [] };
      b.nums.push(s.slipNo);
      books.set(k, b);
    }
    const rows: ReportRow[] = [];
    let total = 0;
    for (const b of [...books.values()].sort((x, y) => x.book.localeCompare(y.book, undefined, { numeric: true }))) {
      const min = Math.min(...b.nums);
      const max = Math.max(...b.nums);
      const used = new Set(b.nums).size;
      for (const g of findGaps(b.nums)) {
        const count = g.to - g.from + 1;
        total += count;
        // individual rows for small gaps, one range row for large ones
        if (count <= 50) {
          for (let n = g.from; n <= g.to; n++) rows.push({ ...stCell(ctx, b.stationId), slipBookNo: b.book, slipNo: String(n), count: '1', range: `${min} - ${max}`, used: String(used) });
        } else {
          rows.push({ ...stCell(ctx, b.stationId), slipBookNo: b.book, slipNo: `${g.from} - ${g.to}`, count: String(count), range: `${min} - ${max}`, used: String(used) });
        }
      }
    }
    return {
      title: 'Missing Slip No',
      subtitle: [book ? `Book ${book}` : 'All slip books', from || to ? `${from ? fd(from) : '...'} to ${to ? fd(to) : '...'}` : 'All dates'].join(' | '),
      columns: [
        ...stationCols(ctx), col('slipBookNo', 'Slip Book'), col('slipNo', 'Missing Slip No'), col('count', 'Count', 'text', 'right'), col('range', 'Book Range Used'), col('used', 'Slips Entered', 'text', 'right'),
      ],
      rows,
      totals: { slipNo: 'Total missing', count: String(total) },
    };
  },
};

// ───────────────────────── Credit sales profit ─────────────────────────

const creditSheet: ReportDef = {
  key: 'credit-sheet',
  title: 'Credit Sales Sheet',
  filters: [F.from, F.to, F.customer, F.product, { key: 'slipBookNo', label: 'Slip book no', type: 'text' }],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const sales = await ctx.prisma.creditSale.findMany({
      where: {
        stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
        ...(p.str('customerId') ? { customerId: p.str('customerId') } : {}),
        ...(p.str('productId') ? { productId: p.str('productId') } : {}),
        ...(p.str('slipBookNo') ? { slipBookNo: p.str('slipBookNo') } : {}),
      },
      orderBy: [{ businessDate: 'asc' }, { slipBookNo: 'asc' }, { slipNo: 'asc' }],
    });
    const customers = await accountNames(ctx, sales.map((s) => s.customerId));
    const products = await productNames(ctx, sales.map((s) => s.productId));
    const shiftIds = [...new Set(sales.map((s) => s.shiftId).filter((id): id is string => !!id))];
    const employeeIds = [...new Set(sales.map((s) => s.employeeId).filter((id): id is string => !!id))];
    const [shifts, employees] = await Promise.all([
      ctx.prisma.shift.findMany({ where: { id: { in: shiftIds }, stationId: inStations(ctx) }, include: { template: true } }),
      ctx.prisma.employee.findMany({ where: { id: { in: employeeIds }, stationId: inStations(ctx) } }),
    ]);
    const shiftById = new Map(shifts.map((s) => [s.id, `${s.template.name} (${s.docNo})`]));
    const employeeById = new Map(employees.map((e) => [e.id, e.name]));
    const rows: ReportRow[] = sales.map((s) => ({
      ...stCell(ctx, s.stationId), date: fd(s.businessDate), docNo: s.docNo,
      slip: `${s.slipBookNo}/${s.slipNo}`, customer: customers.get(s.customerId) ?? '', vehicle: s.vehicleNo ?? '',
      product: products.get(s.productId) ?? '', liters: fq(s.liters), rate: fm(s.rate), amount: fm(s.amount),
      shift: s.shiftId ? shiftById.get(s.shiftId) ?? '' : '', nozzleMan: s.employeeId ? employeeById.get(s.employeeId) ?? '' : '',
    }));
    return {
      title: 'Credit Sales Sheet',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('slip', 'Slip Book / No'),
        col('customer', 'Customer'), col('vehicle', 'Vehicle'), col('product', 'Product'),
        col('liters', 'Liters', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'),
        col('shift', 'Shift'), col('nozzleMan', 'Nozzle Man'),
      ],
      rows,
      totals: { customer: 'Total', ...sumRows(rows, ['liters', 'amount'], { liters: 'qty', amount: 'money' }) },
    };
  },
};

const creditSalesProfit: ReportDef = {
  key: 'credit-sales-profit',
  title: 'Credit Sales Profit Detail',
  filters: [F.from, F.to, F.customer, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const sales = await ctx.prisma.creditSale.findMany({
      where: {
        stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
        ...(p.str('customerId') ? { customerId: p.str('customerId') } : {}), ...(p.str('productId') ? { productId: p.str('productId') } : {}),
      },
      orderBy: [{ businessDate: 'asc' }, { slipBookNo: 'asc' }, { slipNo: 'asc' }],
    });
    // Cost at the time: the shift's meter-reading cost rate for that product, else the last stock issue cost, else current avg cost.
    const shiftIds = [...new Set(sales.map((s) => s.shiftId).filter((x): x is string => !!x))];
    const readingCost = new Map<string, Decimal>();
    if (shiftIds.length) {
      const rs = await ctx.prisma.nozzleReading.findMany({ where: { shiftId: { in: shiftIds }, costRate: { gt: 0 } }, select: { shiftId: true, costRate: true, nozzle: { select: { productId: true } } } });
      for (const r of rs) {
        const k = `${r.shiftId}|${r.nozzle.productId}`;
        if (!readingCost.has(k)) readingCost.set(k, D(r.costRate));
      }
    }
    const products = new Map((await ctx.prisma.product.findMany({ where: { id: { in: [...new Set(sales.map((s) => s.productId))] } } })).map((x) => [x.id, x]));
    const movementCost = new Map<string, Decimal | null>();
    const costFor = async (productId: string, date: Date, shiftId: string | null): Promise<Decimal> => {
      if (shiftId) {
        const c = readingCost.get(`${shiftId}|${productId}`);
        if (c) return c;
      }
      const k = `${productId}|${ymd(date)}`;
      if (!movementCost.has(k)) {
        const mv = await ctx.prisma.stockMovement.findFirst({
          where: { productId, businessDate: { lte: date }, type: { in: ['METER_SALE', 'DIRECT_SALE'] }, costRate: { gt: 0 } },
          orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
        });
        movementCost.set(k, mv ? D(mv.costRate) : null);
      }
      return movementCost.get(k) ?? D(products.get(productId)?.avgCost);
    };
    const cust = await accountNames(ctx, sales.map((s) => s.customerId));
    const rows: ReportRow[] = [];
    for (const s of sales) {
      const costRate = await costFor(s.productId, s.businessDate, s.shiftId);
      const cost = D(s.liters).times(costRate);
      rows.push({
        ...stCell(ctx, s.stationId), date: fd(s.businessDate), docNo: s.docNo, slip: `${s.slipBookNo}/${s.slipNo}`, customer: cust.get(s.customerId) ?? '', vehicleNo: s.vehicleNo ?? '',
        product: products.get(s.productId)?.name ?? '', liters: fq(s.liters), rate: fm(s.rate), amount: fm(s.amount), costRate: fm(costRate), cost: fm(cost), profit: fm(D(s.amount).minus(fm(cost))),
      });
    }
    const kinds = { liters: 'qty', amount: 'money', cost: 'money', profit: 'money' } as const;
    return {
      title: 'Credit Sales Profit Detail',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('slip', 'Slip'), col('customer', 'Customer'), col('vehicleNo', 'Vehicle'), col('product', 'Product'),
        col('liters', 'Liters', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'), col('costRate', 'Cost Rate', 'money'), col('cost', 'Cost', 'money'), col('profit', 'Profit', 'money'),
      ],
      rows,
      totals: { customer: 'Total', ...sumRows(rows, Object.keys(kinds), kinds) },
    };
  },
};

// ───────────────────────── Direct sales ─────────────────────────

const directSales: ReportDef = {
  key: 'direct-sales',
  title: 'Direct Sale Report',
  filters: [F.from, F.to, F.customer, F.product, { key: 'tankId', label: 'Tank', type: 'tank' }],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const ds = await ctx.prisma.directSale.findMany({
      where: {
        stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
        ...(p.str('customerId') ? { customerId: p.str('customerId') } : {}), ...(p.str('productId') ? { productId: p.str('productId') } : {}),
        ...(p.str('tankId') ? { tankId: p.str('tankId') } : {}),
      },
      orderBy: [{ businessDate: 'asc' }, { docNo: 'asc' }],
    });
    const cust = await accountNames(ctx, ds.map((d) => d.customerId));
    const prod = await productNames(ctx, ds.map((d) => d.productId));
    const tanks = await tankNames(ctx, ds.map((d) => d.tankId));
    const rows: ReportRow[] = ds.map((d) => {
      const cost = D(d.liters).times(D(d.costRate));
      return {
        ...stCell(ctx, d.stationId), date: fd(d.businessDate), docNo: d.docNo, mode: d.paymentMode, party: (d.customerId ? cust.get(d.customerId) : d.partyName) ?? d.partyName ?? '',
        vehicleNo: d.vehicleNo ?? '', product: prod.get(d.productId) ?? '', tank: tanks.get(d.tankId) ?? '', liters: fq(d.liters), rate: fm(d.rate), amount: fm(d.amount),
        cost: fm(cost), profit: fm(D(d.amount).minus(fm(cost))),
      };
    });
    const kinds = { liters: 'qty', amount: 'money', cost: 'money', profit: 'money' } as const;
    return {
      title: 'Direct Sale Report',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('mode', 'Mode'), col('party', 'Party'), col('vehicleNo', 'Vehicle'), col('product', 'Product'),
        col('tank', 'Tank'), col('liters', 'Liters', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'), col('cost', 'Cost', 'money'), col('profit', 'Profit', 'money'),
      ],
      rows,
      totals: { party: 'Total', ...sumRows(rows, Object.keys(kinds), kinds) },
    };
  },
};

// ───────────────────────── Lubricant profit ─────────────────────────

const lubeProfit: ReportDef = {
  key: 'lube-profit',
  title: 'Lubricant Profit Detail',
  filters: [F.from, F.to, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const productId = p.str('productId');
    const sales = await ctx.prisma.lubeSale.findMany({
      where: { stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to }, ...(productId ? { lines: { some: { productId } } } : {}) },
      include: { lines: true },
      orderBy: [{ businessDate: 'asc' }, { docNo: 'asc' }],
    });
    const prod = await productNames(ctx, sales.flatMap((s) => s.lines.map((l) => l.productId)));
    const cust = await accountNames(ctx, sales.map((s) => s.customerId));
    const rows: ReportRow[] = [];
    let discount = zero();
    for (const s of sales) {
      if (!productId) discount = discount.plus(D(s.discount));
      for (const l of s.lines) {
        if (productId && l.productId !== productId) continue;
        const cost = D(l.qty).times(D(l.costRate));
        rows.push({
          ...stCell(ctx, s.stationId), date: fd(s.businessDate), docNo: s.docNo, mode: s.paymentMode, customer: s.customerId ? cust.get(s.customerId) ?? '' : '',
          product: prod.get(l.productId) ?? '', qty: fq(l.qty), rate: fm(l.rate), amount: fm(l.amount), costRate: fm(l.costRate), cost: fm(cost), profit: fm(D(l.amount).minus(fm(cost))),
        });
      }
    }
    const kinds = { qty: 'qty', amount: 'money', cost: 'money', profit: 'money' } as const;
    const t = sumRows(rows, Object.keys(kinds), kinds);
    if (!discount.isZero()) rows.push({ _bold: true, date: '', product: 'Less: discounts allowed', amount: fm(discount.neg()), profit: fm(discount.neg()) });
    return {
      title: 'Lubricant Profit Detail',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('mode', 'Mode'), col('customer', 'Customer'), col('product', 'Item'), col('qty', 'Qty', 'qty'),
        col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'), col('costRate', 'Cost Rate', 'money'), col('cost', 'Cost', 'money'), col('profit', 'Profit', 'money'),
      ],
      rows,
      totals: {
        product: 'Total (net of discount)', qty: t.qty, amount: fm(D(t.amount).minus(discount)), cost: t.cost, profit: fm(D(t.profit).minus(discount)),
        grossProfit: t.profit, discount: fm(discount),
      },
    };
  },
};

// ───────────────────────── Delete history ─────────────────────────

const SUMMARY_KEYS = ['docNo', 'voucherRef', 'name', 'lotNo', 'invoiceNo', 'slipBookNo', 'slipNo', 'businessDate', 'type', 'paymentMode', 'liters', 'qty', 'amount', 'total', 'narration', 'remarks'];

function summarize(v: unknown): string {
  if (!v || typeof v !== 'object') return '';
  const o = v as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of SUMMARY_KEYS) {
    const x = o[k];
    if (x == null || x === '' || typeof x === 'object') continue;
    let s = String(x);
    if (k === 'businessDate' && /^\d{4}-\d{2}-\d{2}/.test(s)) s = fd(new Date(s.slice(0, 10)));
    parts.push(`${k}: ${s}`);
  }
  if (Array.isArray(o.lines)) parts.push(`lines: ${o.lines.length}`);
  return parts.join(', ');
}

const deleteHistory: ReportDef = {
  key: 'delete-history',
  title: 'Delete History',
  filters: [F.from, F.to, { key: 'entity', label: 'Document type', type: 'text' }],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const entity = p.str('entity');
    const logs = await ctx.prisma.auditLog.findMany({
      where: { stationId: inStations(ctx), action: 'DELETE', createdAt: instantRange(from, to), ...(entity ? { entity } : {}) },
      include: { user: { select: { name: true, username: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const rows: ReportRow[] = logs.map((l) => {
      const after = (l.after ?? {}) as Record<string, unknown>;
      const before = (l.before ?? {}) as Record<string, unknown>;
      const reason = after.reason ?? after.deleteReason ?? before.deleteReason ?? '';
      return {
        ...(l.stationId ? stCell(ctx, l.stationId) : {}), when: fdt(l.createdAt), user: l.user ? `${l.user.name} (${l.user.username})` : '', ip: l.ip ?? '',
        entity: l.entity, entityId: l.entityId ?? '', summary: summarize(l.before), reason: typeof reason === 'string' ? reason : String(reason),
      };
    });
    return {
      title: 'Delete History',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('when', 'When'), col('user', 'User'), col('entity', 'Document'), col('entityId', 'Id'), col('summary', 'Deleted record'), col('reason', 'Reason'), col('ip', 'IP'),
      ],
      rows,
      totals: { user: 'Total deletions', entity: String(rows.length) },
    };
  },
};

export const salesReports: ReportDef[] = [sales, shiftReport, nozzleMan, meterReading, creditSheet, missingSlips, creditSalesProfit, directSales, lubeProfit, deleteHistory];
