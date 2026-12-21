import { Injectable } from '@nestjs/common';
import { D, Decimal, liters, money } from '../common/decimal';
import { addDays, todayPk, ymd } from '../common/dates';
import { SYS } from '../core/accounts-setup.service';
import { PrismaService } from '../prisma/prisma.service';

const zero = () => new Decimal(0);
const m2 = (v: Decimal) => money(v).toFixed(2);
const q3 = (v: Decimal) => liters(v).toFixed(3);

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async get(stationId: string) {
    const today = todayPk();
    const trendFrom = addDays(today, -29);
    const db = this.prisma;

    // ── today's sales by product: meter readings + direct sales + lubricant lines
    const products = await db.product.findMany({ where: { stationId }, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    const byProduct = new Map<string, { liters: Decimal; amount: Decimal }>();
    const addP = (pid: string, l: unknown, a: unknown) => {
      const cur = byProduct.get(pid) ?? { liters: zero(), amount: zero() };
      cur.liters = cur.liters.plus(D(l as string));
      cur.amount = cur.amount.plus(D(a as string));
      byProduct.set(pid, cur);
    };
    const todayReadings = await db.nozzleReading.findMany({
      where: { stationId, shift: { businessDate: today } },
      select: { salesLiters: true, amount: true, nozzle: { select: { productId: true } } },
    });
    for (const r of todayReadings) addP(r.nozzle.productId, r.salesLiters, r.amount);
    const todayDirect = await db.directSale.groupBy({ by: ['productId'], where: { stationId, status: 'POSTED', businessDate: today }, _sum: { liters: true, amount: true } });
    for (const d of todayDirect) addP(d.productId, d._sum.liters, d._sum.amount);
    const todayLube = await db.lubeSaleLine.groupBy({
      by: ['productId'],
      where: { lubeSale: { stationId, status: 'POSTED', businessDate: today } },
      _sum: { qty: true, amount: true },
    });
    for (const l of todayLube) addP(l.productId, l._sum.qty, l._sum.amount);
    const salesByProduct = products
      .filter((p) => byProduct.has(p.id))
      .map((p) => ({ productId: p.id, product: p.name, category: p.category, unit: p.category === 'FUEL' ? 'L' : (p.unit || 'pcs'), quantity: q3(byProduct.get(p.id)!.liters), liters: q3(byProduct.get(p.id)!.liters), amount: m2(byProduct.get(p.id)!.amount) }));
    const totalSales = [...byProduct.values()].reduce((s, v) => s.plus(v.amount), zero());

    // ── shifts
    const open = await db.shift.findMany({ where: { stationId, status: 'OPEN' }, include: { template: true }, orderBy: { openedAt: 'asc' } });
    const lastClosed = await db.shift.findFirst({ where: { stationId, status: 'CLOSED' }, include: { template: true }, orderBy: { closedAt: 'desc' } });
    const shiftOut = (s: NonNullable<typeof lastClosed>) => ({
      id: s.id, docNo: s.docNo, name: s.template.name, businessDate: ymd(s.businessDate), status: s.status,
      openedAt: s.openedAt.toISOString(), closedAt: s.closedAt ? s.closedAt.toISOString() : null,
      shortExcess: s.shortExcess != null ? m2(D(s.shortExcess)) : null,
    });

    // ── balances
    const accounts = await db.account.findMany({
      where: { stationId, isGroup: false, OR: [{ systemKey: SYS.CASH_IN_HAND }, { type: { in: ['CUSTOMER', 'SUPPLIER'] } }] },
    });
    const sums = accounts.length
      ? await db.journalLine.groupBy({ by: ['accountId'], where: { accountId: { in: accounts.map((a) => a.id) } }, _sum: { debit: true, credit: true } })
      : [];
    const mov = new Map(sums.map((s) => [s.accountId, D(s._sum.debit).minus(D(s._sum.credit))]));
    let cashInHand = zero();
    let receivables = zero();
    let payables = zero();
    for (const a of accounts) {
      const bal = D(a.openingBalance).times(a.openingType === 'DR' ? 1 : -1).plus(mov.get(a.id) ?? zero());
      if (a.systemKey === SYS.CASH_IN_HAND) cashInHand = cashInHand.plus(bal);
      else if (a.type === 'CUSTOMER' && bal.gt(0)) receivables = receivables.plus(bal);
      else if (a.type === 'SUPPLIER' && bal.lt(0)) payables = payables.plus(bal.abs());
    }

    // ── tanks
    const tanks = await db.tank.findMany({ where: { stationId, active: true }, include: { product: true }, orderBy: { name: 'asc' } });
    const tanksOut = tanks.map((t) => {
      const cap = D(t.capacity);
      const pct = cap.gt(0) ? D(t.stockQty).div(cap).times(100) : zero();
      return { id: t.id, name: t.name, product: t.product.name, productId: t.productId, stockQty: q3(D(t.stockQty)), capacity: q3(cap), deadStock: q3(D(t.deadStock)), pct: pct.toDecimalPlaces(2).toFixed(2) };
    });

    // ── low-stock lubricants
    const lowStock = products
      .filter((p) => p.category === 'LUBRICANT' && p.active && D(p.stockQty).lte(D(p.reorderLevel)))
      .map((p) => ({ id: p.id, name: p.name, brand: p.brand, unit: p.unit, stockQty: q3(D(p.stockQty)), reorderLevel: q3(D(p.reorderLevel)) }));

    // ── 30-day trend
    const trend = new Map<string, { liters: Decimal; fuel: Decimal; lube: Decimal }>();
    for (let i = 0; i < 30; i++) trend.set(ymd(addDays(trendFrom, i)), { liters: zero(), fuel: zero(), lube: zero() });
    const range = { gte: trendFrom, lte: today };
    const shifts = await db.shift.findMany({ where: { stationId, businessDate: range }, select: { id: true, businessDate: true } });
    if (shifts.length) {
      const rs = await db.nozzleReading.groupBy({ by: ['shiftId'], where: { shiftId: { in: shifts.map((s) => s.id) } }, _sum: { salesLiters: true, amount: true } });
      const dateOf = new Map(shifts.map((s) => [s.id, ymd(s.businessDate)]));
      for (const r of rs) {
        const t = trend.get(dateOf.get(r.shiftId)!);
        if (!t) continue;
        t.liters = t.liters.plus(D(r._sum.salesLiters));
        t.fuel = t.fuel.plus(D(r._sum.amount));
      }
    }
    const ds = await db.directSale.groupBy({ by: ['businessDate'], where: { stationId, status: 'POSTED', businessDate: range }, _sum: { liters: true, amount: true } });
    for (const d of ds) {
      const t = trend.get(ymd(d.businessDate));
      if (!t) continue;
      t.liters = t.liters.plus(D(d._sum.liters));
      t.fuel = t.fuel.plus(D(d._sum.amount));
    }
    const ls = await db.lubeSale.groupBy({ by: ['businessDate'], where: { stationId, status: 'POSTED', businessDate: range }, _sum: { total: true } });
    for (const l of ls) {
      const t = trend.get(ymd(l.businessDate));
      if (t) t.lube = t.lube.plus(D(l._sum.total));
    }
    const salesTrend = [...trend.entries()].map(([date, t]) => ({
      date, liters: q3(t.liters), fuelAmount: m2(t.fuel), lubeAmount: m2(t.lube), amount: m2(t.fuel.plus(t.lube)),
    }));

    return {
      date: ymd(today),
      today: { salesByProduct, totalSales: m2(totalSales) },
      shifts: { open: open.map(shiftOut), lastClosed: lastClosed ? shiftOut(lastClosed) : null },
      cashInHand: m2(cashInHand),
      receivables: m2(receivables),
      payables: m2(payables),
      tanks: tanksOut,
      lowStock,
      salesTrend,
    };
  }
}
