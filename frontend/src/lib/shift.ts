import Decimal from 'decimal.js';
import { D } from './format';
import { asArray, pick } from './utils';
import type { Employee, Nozzle } from './types';

export interface ReadingRow {
  id: string;
  nozzleId: string;
  unitNo: number | string;
  productId: string;
  productName: string;
  tankName: string;
  employeeId: string;
  employeeName: string;
  segmentNo: number;
  openingMeter: string;
  closingMeter: string; // '' when not entered
  testLiters: string;
  rate: string;
  salesLiters: string;
  amount: string;
  /** earlier rate segment (closed by a rate-change snapshot) */
  lockedSegment: boolean;
}

export interface ReadingGroup {
  productId: string;
  productName: string;
  rows: ReadingRow[];
}

/**
 * GET /shifts/:id returns readings "grouped by product with subtotals". Accept both
 * a grouped shape ([{product, readings|rows, subtotal}]) and a flat array, and
 * resolve names from the nozzle / employee masters.
 */
export function normalizeReadings(shift: any, nozzles: Nozzle[] = [], employees: Employee[] = []): ReadingGroup[] {
  const nz = new Map(nozzles.map((n) => [n.id, n]));
  const em = new Map(employees.map((e) => [e.id, e]));
  const src = asArray(shift?.readings ?? shift?.groups);
  const flat: any[] = [];
  for (const item of src) {
    const inner = item?.readings ?? item?.rows ?? item?.items;
    if (Array.isArray(inner)) for (const r of inner) flat.push({ ...r, __group: item });
    else flat.push(item);
  }
  const rows: ReadingRow[] = flat.map((r) => {
    const n = nz.get(r.nozzleId) ?? r.nozzle;
    const g = r.__group;
    const productId = pick<string>(r, 'productId', 'nozzle.productId', 'product.id') ?? n?.productId ?? pick<string>(g, 'productId', 'product.id') ?? '';
    const employeeId = r.employeeId ?? pick<string>(r, 'employee.id') ?? '';
    return {
      id: r.id,
      nozzleId: r.nozzleId ?? n?.id ?? '',
      unitNo: r.unitNo ?? pick(r, 'nozzle.unitNo') ?? n?.unitNo ?? '',
      productId,
      productName: pick<string>(r, 'productName', 'product.name', 'nozzle.product.name') ?? n?.product?.name ?? pick<string>(g, 'productName', 'product.name', 'product') ?? '',
      tankName: (typeof r.tank === 'string' ? r.tank : undefined) ?? pick<string>(r, 'tankName', 'tank.name', 'nozzle.tank.name') ?? n?.tank?.name ?? '',
      employeeId,
      employeeName: (typeof r.employee === 'string' ? r.employee : undefined) ?? pick<string>(r, 'employeeName', 'employee.name') ?? em.get(employeeId)?.name ?? '',
      segmentNo: Number(r.segmentNo ?? 1),
      openingMeter: String(r.openingMeter ?? '0'),
      closingMeter: r.closingMeter === null || r.closingMeter === undefined ? '' : String(r.closingMeter),
      testLiters: String(r.testLiters ?? '0'),
      rate: String(r.rate ?? '0'),
      salesLiters: String(r.salesLiters ?? '0'),
      amount: String(r.amount ?? '0'),
      lockedSegment: false,
    };
  });
  // only the latest segment of each nozzle is editable
  const maxSeg = new Map<string, number>();
  for (const r of rows) maxSeg.set(r.nozzleId, Math.max(maxSeg.get(r.nozzleId) ?? 0, r.segmentNo));
  for (const r of rows) r.lockedSegment = r.segmentNo < (maxSeg.get(r.nozzleId) ?? 0);
  rows.sort((a, b) => a.productName.localeCompare(b.productName) || Number(a.unitNo) - Number(b.unitNo) || a.segmentNo - b.segmentNo);
  const groups: ReadingGroup[] = [];
  for (const r of rows) {
    let g = groups.find((x) => x.productId === r.productId && x.productName === r.productName);
    if (!g) groups.push((g = { productId: r.productId, productName: r.productName, rows: [] }));
    g.rows.push(r);
  }
  return groups;
}

export function computeReading(opening: string, closing: string, test: string, rate: string) {
  if (closing.trim() === '') return { sales: null as Decimal | null, amount: null as Decimal | null, error: '' };
  const o = D(opening);
  const c = D(closing);
  const t = D(test);
  if (c.lt(o)) return { sales: null, amount: null, error: 'Closing < opening' };
  if (t.lt(0)) return { sales: null, amount: null, error: 'Test < 0' };
  const sales = c.minus(o).minus(t);
  if (sales.lt(0)) return { sales: null, amount: null, error: 'Test > dispensed' };
  return { sales, amount: sales.times(D(rate)).toDecimalPlaces(2), error: '' };
}

export const NOTES = ['5000', '1000', '500', '100', '50', '20', '10'] as const;

export function denominationTotal(counts: Record<string, string>) {
  let t = new Decimal(0);
  for (const n of NOTES) t = t.plus(D(n).times(D(counts[n] || '0')));
  return t.plus(D(counts.coins || '0'));
}

export function denominationPayload(counts: Record<string, string>) {
  const out: Record<string, number | string> = {};
  for (const n of NOTES) out[n] = Number(D(counts[n] || '0').toFixed(0));
  out.coins = D(counts.coins || '0').toFixed(2);
  return out;
}
