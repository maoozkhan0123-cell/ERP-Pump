import { Prisma } from '@prisma/client';
import { D, Decimal } from '../../common/decimal';
import { ReportDef, ReportFilter, ReportRow } from '../report.types';
import {
  accountNames, col, fd, fdt, fm, fq, inStations, instantRange, periodText, productNames, stationCode, stationCols, sumRows, tankNames, userNames,
} from '../report.utils';

const F = {
  from: { key: 'from', label: 'From', type: 'date' } as ReportFilter,
  to: { key: 'to', label: 'To', type: 'date' } as ReportFilter,
  product: { key: 'productId', label: 'Product', type: 'product' } as ReportFilter,
  tank: { key: 'tankId', label: 'Tank', type: 'tank' } as ReportFilter,
  supplier: { key: 'supplierId', label: 'Supplier', type: 'supplier' } as ReportFilter,
  customer: { key: 'customerId', label: 'Customer', type: 'customer' } as ReportFilter,
};

// ───────────────────────── Stock ─────────────────────────

const stock: ReportDef = {
  key: 'stock',
  title: 'Stock Report',
  filters: [F.product],
  async run(ctx, p) {
    const productId = p.str('productId');
    const products = await ctx.prisma.product.findMany({
      where: { stationId: inStations(ctx), active: true, ...(productId ? { id: productId } : {}) },
      include: { tanks: { where: { active: true }, orderBy: { name: 'asc' } } },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    const rows: ReportRow[] = [];
    let fuelValue = new Decimal(0);
    let lubeValue = new Decimal(0);
    let fuelQty = new Decimal(0);
    const st = (id: string) => (ctx.consolidated ? { station: stationCode(ctx, id) } : {});

    const fuels = products.filter((p) => p.category === 'FUEL');
    if (fuels.length) rows.push({ _bold: true, category: 'FUEL', item: '' });
    for (const pr of fuels) {
      const avg = D(pr.avgCost);
      for (const t of pr.tanks) {
        const qty = D(t.stockQty);
        const pct = D(t.capacity).gt(0) ? qty.div(D(t.capacity)).times(100) : new Decimal(0);
        rows.push({
          ...st(pr.stationId), category: 'Fuel', item: pr.name, tank: t.name, unit: pr.unit, qty: fq(qty), avgCost: fm(avg), value: fm(qty.times(avg)),
          capacity: fq(t.capacity), reorderLevel: '', status: `${pct.toFixed(1)}% full`,
        });
      }
      const qty = D(pr.stockQty);
      const value = qty.times(avg);
      fuelQty = fuelQty.plus(qty);
      fuelValue = fuelValue.plus(value);
      rows.push({
        _bold: true, ...st(pr.stationId), category: 'Fuel', item: `${pr.name} total`, tank: `${pr.tanks.length} tank(s)`, unit: pr.unit,
        qty: fq(qty), avgCost: fm(avg), value: fm(value), capacity: fq(pr.tanks.reduce((s, t) => s.plus(D(t.capacity)), new Decimal(0))), reorderLevel: '', status: '',
      });
    }

    const lubes = products.filter((p) => p.category === 'LUBRICANT');
    if (lubes.length) rows.push({ _bold: true, category: 'LUBRICANTS', item: '' });
    for (const pr of lubes) {
      const qty = D(pr.stockQty);
      const avg = D(pr.avgCost);
      const value = qty.times(avg);
      lubeValue = lubeValue.plus(value);
      const low = qty.lte(D(pr.reorderLevel));
      rows.push({
        ...st(pr.stationId), category: 'Lubricant', item: [pr.name, pr.brand, pr.packSize].filter(Boolean).join(' / '), tank: '', unit: pr.unit,
        qty: fq(qty), avgCost: fm(avg), value: fm(value), capacity: '', reorderLevel: fq(pr.reorderLevel), status: low ? 'REORDER' : 'OK',
      });
    }
    return {
      title: 'Stock Report',
      subtitle: `Current stock as of ${fdt(new Date())}`,
      columns: [
        ...stationCols(ctx), col('category', 'Category'), col('item', 'Product'), col('tank', 'Tank'), col('unit', 'Unit'), col('qty', 'Qty', 'qty'),
        col('avgCost', 'Avg Cost', 'money'), col('value', 'Value', 'money'), col('capacity', 'Capacity', 'qty'), col('reorderLevel', 'Reorder Lvl', 'qty'), col('status', 'Status'),
      ],
      rows,
      totals: { item: 'Total stock value', value: fm(fuelValue.plus(lubeValue)), fuelQty: fq(fuelQty), fuelValue: fm(fuelValue), lubeValue: fm(lubeValue) },
    };
  },
};

// ───────────────────────── Purchases ─────────────────────────

const purchases: ReportDef = {
  key: 'purchases',
  title: 'Purchase Report',
  filters: [F.from, F.to, F.supplier, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const productId = p.str('productId');
    const supplierId = p.str('supplierId') ?? p.str('accountId');
    const docs = await ctx.prisma.purchase.findMany({
      where: {
        stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
        ...(supplierId ? { supplierId } : {}), ...(productId ? { lines: { some: { productId } } } : {}),
      },
      include: { lines: true },
      orderBy: [{ businessDate: 'asc' }, { docNo: 'asc' }],
    });
    const sup = await accountNames(ctx, docs.map((d) => d.supplierId));
    const prod = await productNames(ctx, docs.flatMap((d) => d.lines.map((l) => l.productId)));
    const tanks = await tankNames(ctx, docs.flatMap((d) => d.lines.map((l) => l.tankId)));
    const rows: ReportRow[] = [];
    for (const d of docs) {
      const lines = d.lines.filter((l) => !productId || l.productId === productId);
      lines.forEach((l, i) => {
        rows.push({
          ...(ctx.consolidated ? { station: stationCode(ctx, d.stationId) } : {}),
          date: fd(d.businessDate), docNo: d.docNo, invoiceNo: d.invoiceNo ?? '', supplier: sup.get(d.supplierId) ?? '', tankerNo: d.tankerNo ?? '',
          product: prod.get(l.productId) ?? '', tank: l.tankId ? tanks.get(l.tankId) ?? '' : '', qty: fq(l.qty), rate: fm(l.rate), amount: fm(l.amount),
          decant: l.decantShortL != null ? fq(l.decantShortL) : '',
          freight: i === 0 ? fm(d.freight) : '', tax: i === 0 ? fm(d.tax) : '', total: i === 0 ? fm(d.total) : '',
        });
      });
    }
    return {
      title: 'Purchase Report',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('invoiceNo', 'Invoice'), col('supplier', 'Supplier'), col('tankerNo', 'Tanker'),
        col('product', 'Product'), col('tank', 'Tank'), col('qty', 'Qty', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'),
        col('decant', 'Decant +/-', 'qty'), col('freight', 'Freight', 'money'), col('tax', 'Tax', 'money'), col('total', 'Invoice Total', 'money'),
      ],
      rows,
      totals: { supplier: 'Total', ...sumRows(rows, ['qty', 'amount', 'decant', 'freight', 'tax', 'total'], { qty: 'qty', decant: 'qty', amount: 'money', freight: 'money', tax: 'money', total: 'money' }) },
    };
  },
};

// ───────────────────────── Dip variance ─────────────────────────

const dipVariance: ReportDef = {
  key: 'dip-variance',
  title: 'Tank Dip vs Book Variance',
  filters: [F.from, F.to, F.tank],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const tankId = p.str('tankId');
    const dips = await ctx.prisma.tankDip.findMany({
      where: { stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to }, ...(tankId ? { tankId } : {}) },
      include: { tank: { include: { product: true } }, shift: { include: { template: true } } },
      orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }],
    });
    const rows: ReportRow[] = dips.map((d) => ({
      ...(ctx.consolidated ? { station: stationCode(ctx, d.stationId) } : {}),
      date: fd(d.businessDate), tank: d.tank.name, product: d.tank.product.name, shift: d.shift ? `${d.shift.template.name} (${d.shift.docNo})` : 'Day',
      dipMm: D(d.dipMm).toFixed(1), dipLiters: fq(d.dipLiters), bookStock: fq(d.bookStock), varianceL: fq(d.varianceL),
      variancePct: D(d.variancePct).toFixed(3), value: fm(D(d.varianceL).times(D(d.tank.product.avgCost))), flagged: d.flagged ? 'YES' : '',
    }));
    return {
      title: 'Tank Dip vs Book Variance',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('tank', 'Tank'), col('product', 'Product'), col('shift', 'Shift'), col('dipMm', 'Dip mm', 'text', 'right'),
        col('dipLiters', 'Dip Ltr', 'qty'), col('bookStock', 'Book Ltr', 'qty'), col('varianceL', 'Variance L', 'qty'), col('variancePct', 'Var %', 'text', 'right'),
        col('value', 'Value @ Avg', 'money'), col('flagged', 'Flag', 'text', 'center'),
      ],
      rows,
      totals: { tank: 'Total', ...sumRows(rows, ['varianceL', 'value'], { varianceL: 'qty', value: 'money' }) },
    };
  },
};

// ───────────────────────── Rate history ─────────────────────────

const rateHistory: ReportDef = {
  key: 'rate-history',
  title: 'Rate History',
  filters: [F.from, F.to, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const productId = p.str('productId');
    const rates = await ctx.prisma.rateHistory.findMany({
      where: { stationId: inStations(ctx), effectiveAt: instantRange(from, to), ...(productId ? { productId } : {}) },
      include: { product: true },
      orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }],
    });
    // previous rate per product, to show the change
    const prev = new Map<string, Decimal>();
    for (const pid of [...new Set(rates.map((r) => r.productId))]) {
      const before = await ctx.prisma.rateHistory.findFirst({ where: { productId: pid, effectiveAt: { lt: instantRange(from, to).gte } }, orderBy: { effectiveAt: 'desc' } });
      if (before) prev.set(pid, D(before.sellingRate));
    }
    const users = await userNames(ctx, rates.map((r) => r.createdById));
    const rows: ReportRow[] = rates.map((r) => {
      const old = prev.get(r.productId);
      prev.set(r.productId, D(r.sellingRate));
      return {
        ...(ctx.consolidated ? { station: stationCode(ctx, r.stationId) } : {}),
        effectiveAt: fdt(r.effectiveAt), product: r.product.name, sellingRate: fm(r.sellingRate), change: old ? fm(D(r.sellingRate).minus(old)) : '',
        purchaseRate: fm(r.purchaseRate), margin: fm(D(r.sellingRate).minus(D(r.purchaseRate))), remarks: r.remarks ?? '', user: r.createdById ? users.get(r.createdById) ?? '' : '',
      };
    });
    return {
      title: 'Rate History',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('effectiveAt', 'Effective At'), col('product', 'Product'), col('sellingRate', 'Selling Rate', 'money'), col('change', 'Change', 'money'),
        col('purchaseRate', 'Purchase Rate', 'money'), col('margin', 'Margin', 'money'), col('remarks', 'Remarks'), col('user', 'By'),
      ],
      rows,
    };
  },
};

// ───────────────────────── Supply business ─────────────────────────

const supplyIn: ReportDef = {
  key: 'supply-in',
  title: 'Supply In Detail',
  filters: [F.from, F.to, F.supplier, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const where: Prisma.SupplyLotWhereInput = {
      stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
      ...(p.str('supplierId') ? { supplierId: p.str('supplierId') } : {}), ...(p.str('productId') ? { productId: p.str('productId') } : {}),
    };
    const lots = await ctx.prisma.supplyLot.findMany({ where, include: { deliveries: { where: { status: 'POSTED' } } }, orderBy: [{ businessDate: 'asc' }, { lotNo: 'asc' }] });
    const sup = await accountNames(ctx, lots.map((l) => l.supplierId));
    const prod = await productNames(ctx, lots.map((l) => l.productId));
    const rows: ReportRow[] = lots.map((l) => {
      const delivered = l.deliveries.reduce((s, d) => s.plus(D(d.qty)), new Decimal(0));
      const cost = D(l.amount).plus(D(l.freight)).plus(D(l.otherExpense));
      return {
        ...(ctx.consolidated ? { station: stationCode(ctx, l.stationId) } : {}),
        date: fd(l.businessDate), docNo: l.docNo, lotNo: l.lotNo, supplier: sup.get(l.supplierId) ?? '', product: prod.get(l.productId) ?? '', vehicleNo: l.vehicleNo ?? '',
        qty: fq(l.qty), rate: fm(l.rate), amount: fm(l.amount), freight: fm(l.freight), otherExpense: fm(l.otherExpense), cost: fm(cost),
        delivered: fq(delivered), balanceQty: fq(D(l.qty).minus(delivered)), status: l.closed ? 'Closed' : 'Open',
      };
    });
    return {
      title: 'Supply In Detail',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('lotNo', 'Lot No'), col('supplier', 'Supplier'), col('product', 'Product'), col('vehicleNo', 'Vehicle'),
        col('qty', 'Qty', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'), col('freight', 'Freight', 'money'), col('otherExpense', 'Other Exp', 'money'),
        col('cost', 'Total Cost', 'money'), col('delivered', 'Delivered', 'qty'), col('balanceQty', 'Balance Qty', 'qty'), col('status', 'Status'),
      ],
      rows,
      totals: {
        supplier: 'Total',
        ...sumRows(rows, ['qty', 'amount', 'freight', 'otherExpense', 'cost', 'delivered', 'balanceQty'], { qty: 'qty', delivered: 'qty', balanceQty: 'qty', amount: 'money', freight: 'money', otherExpense: 'money', cost: 'money' }),
      },
    };
  },
};

const supplyOut: ReportDef = {
  key: 'supply-out',
  title: 'Supply Out',
  filters: [F.from, F.to, F.customer, { key: 'lotId', label: 'Lot', type: 'text' }],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const dels = await ctx.prisma.supplyDelivery.findMany({
      where: {
        stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to },
        ...(p.str('customerId') ? { customerId: p.str('customerId') } : {}), ...(p.str('lotId') ? { lotId: p.str('lotId') } : {}),
      },
      include: { lot: true },
      orderBy: [{ businessDate: 'asc' }, { docNo: 'asc' }],
    });
    const cust = await accountNames(ctx, dels.map((d) => d.customerId));
    const prod = await productNames(ctx, dels.map((d) => d.lot.productId));
    const rows: ReportRow[] = dels.map((d) => ({
      ...(ctx.consolidated ? { station: stationCode(ctx, d.stationId) } : {}),
      date: fd(d.businessDate), docNo: d.docNo, lotNo: d.lot.lotNo, product: prod.get(d.lot.productId) ?? '', customer: cust.get(d.customerId) ?? '', vehicleNo: d.vehicleNo ?? '',
      qty: fq(d.qty), rate: fm(d.rate), amount: fm(d.amount), freight: fm(d.freight),
    }));
    return {
      title: 'Supply Out',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('docNo', 'Doc No'), col('lotNo', 'Lot No'), col('product', 'Product'), col('customer', 'Customer'), col('vehicleNo', 'Vehicle'),
        col('qty', 'Qty', 'qty'), col('rate', 'Rate', 'money'), col('amount', 'Amount', 'money'), col('freight', 'Freight', 'money'),
      ],
      rows,
      totals: { customer: 'Total', ...sumRows(rows, ['qty', 'amount', 'freight'], { qty: 'qty', amount: 'money', freight: 'money' }) },
    };
  },
};

const supplyProfit: ReportDef = {
  key: 'supply-profit',
  title: 'Supply Profit Detail',
  filters: [F.from, F.to, F.product],
  async run(ctx, p) {
    const from = p.from;
    const to = p.to;
    const lots = await ctx.prisma.supplyLot.findMany({
      where: { stationId: inStations(ctx), status: 'POSTED', businessDate: { gte: from, lte: to }, ...(p.str('productId') ? { productId: p.str('productId') } : {}) },
      include: { deliveries: { where: { status: 'POSTED' } } },
      orderBy: [{ businessDate: 'asc' }, { lotNo: 'asc' }],
    });
    const prod = await productNames(ctx, lots.map((l) => l.productId));
    const sup = await accountNames(ctx, lots.map((l) => l.supplierId));
    const rows: ReportRow[] = lots.map((l) => {
      const soldQty = l.deliveries.reduce((s, d) => s.plus(D(d.qty)), new Decimal(0));
      const sales = l.deliveries.reduce((s, d) => s.plus(D(d.amount)), new Decimal(0));
      const delFreight = l.deliveries.reduce((s, d) => s.plus(D(d.freight)), new Decimal(0));
      // Lot profit = sale value − purchase cost − freight − other expenses (incl. delivery freight).
      const profit = sales.minus(D(l.amount)).minus(D(l.freight)).minus(D(l.otherExpense)).minus(delFreight);
      return {
        ...(ctx.consolidated ? { station: stationCode(ctx, l.stationId) } : {}),
        date: fd(l.businessDate), lotNo: l.lotNo, supplier: sup.get(l.supplierId) ?? '', product: prod.get(l.productId) ?? '',
        qtyIn: fq(l.qty), qtyOut: fq(soldQty), purchase: fm(l.amount), freight: fm(l.freight), otherExpense: fm(l.otherExpense), deliveryFreight: fm(delFreight),
        sales: fm(sales), profit: fm(profit),
      };
    });
    return {
      title: 'Supply Profit Detail',
      subtitle: periodText(from, to),
      columns: [
        ...stationCols(ctx), col('date', 'Date', 'date'), col('lotNo', 'Lot No'), col('supplier', 'Supplier'), col('product', 'Product'), col('qtyIn', 'Qty In', 'qty'), col('qtyOut', 'Qty Out', 'qty'),
        col('purchase', 'Purchase', 'money'), col('freight', 'Freight', 'money'), col('otherExpense', 'Other Exp', 'money'), col('deliveryFreight', 'Delivery Frt', 'money'),
        col('sales', 'Sale Value', 'money'), col('profit', 'Profit', 'money'),
      ],
      rows,
      totals: {
        supplier: 'Total',
        ...sumRows(rows, ['qtyIn', 'qtyOut', 'purchase', 'freight', 'otherExpense', 'deliveryFreight', 'sales', 'profit'], {
          qtyIn: 'qty', qtyOut: 'qty', purchase: 'money', freight: 'money', otherExpense: 'money', deliveryFreight: 'money', sales: 'money', profit: 'money',
        }),
      },
    };
  },
};

export const inventoryReports: ReportDef[] = [stock, purchases, dipVariance, rateHistory, supplyIn, supplyOut, supplyProfit];
