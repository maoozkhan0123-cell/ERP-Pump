import { D, Decimal, DecimalLike, liters } from '../../common/decimal';

export interface CalibrationRow {
  mm: DecimalLike;
  liters: DecimalLike;
}

/**
 * Convert a dip reading (mm) to liters using a tank calibration chart.
 * Linear interpolation between the two surrounding rows; readings outside the chart are clamped
 * to the first / last row. All math in Decimal; result rounded to 3 dp (liters).
 */
export function interpolateDip(rows: CalibrationRow[], mm: DecimalLike): Decimal {
  if (!rows.length) throw new Error('Tank has no calibration chart');
  const pts = rows.map((r) => ({ mm: D(r.mm), l: D(r.liters) })).sort((a, b) => a.mm.comparedTo(b.mm));
  const x = D(mm);
  if (x.lte(pts[0].mm)) return liters(pts[0].l);
  const last = pts[pts.length - 1];
  if (x.gte(last.mm)) return liters(last.l);
  for (let i = 1; i < pts.length; i++) {
    const hi = pts[i];
    if (x.lte(hi.mm)) {
      const lo = pts[i - 1];
      if (x.equals(hi.mm)) return liters(hi.l);
      const span = hi.mm.minus(lo.mm);
      if (span.isZero()) return liters(hi.l);
      return liters(lo.l.plus(hi.l.minus(lo.l).times(x.minus(lo.mm)).div(span)));
    }
  }
  return liters(last.l);
}

/**
 * Validate and normalise calibration rows: numeric, non-negative, unique mm, liters non-decreasing with mm.
 * Returns rows sorted by mm. Throws Error with a readable message on bad input.
 */
export function normaliseCalibration(rows: CalibrationRow[]): { mm: Decimal; liters: Decimal }[] {
  const out = rows.map((r, i) => {
    let mm: Decimal;
    let l: Decimal;
    try {
      mm = D(r.mm).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      l = liters(r.liters);
    } catch {
      throw new Error(`Row ${i + 1}: mm and liters must be numbers`);
    }
    if (mm.isNaN() || l.isNaN()) throw new Error(`Row ${i + 1}: mm and liters must be numbers`);
    if (mm.isNegative() || l.isNegative()) throw new Error(`Row ${i + 1}: mm and liters cannot be negative`);
    return { mm, liters: l };
  });
  out.sort((a, b) => a.mm.comparedTo(b.mm));
  for (let i = 1; i < out.length; i++) {
    if (out[i].mm.equals(out[i - 1].mm)) throw new Error(`Duplicate mm value ${out[i].mm.toString()} in calibration`);
    if (out[i].liters.lt(out[i - 1].liters)) throw new Error(`Liters must not decrease as mm increases (at ${out[i].mm.toString()} mm)`);
  }
  return out;
}
