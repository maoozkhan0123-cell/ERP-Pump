import { BadRequestException } from '@nestjs/common';
import { D, Decimal, DecimalLike, liters } from '../../common/decimal';
import { Tx } from '../../prisma/prisma.service';

export interface CalRow {
  mm: DecimalLike;
  liters: DecimalLike;
}

/**
 * Convert a dip (mm) to liters by linear interpolation on a calibration chart.
 * Below the first row / above the last row the nearest segment is extrapolated (clamped at 0).
 */
export function dipToLiters(rows: CalRow[], mm: DecimalLike): Decimal {
  const pts = rows.map((r) => ({ mm: D(r.mm), l: D(r.liters) })).sort((a, b) => a.mm.comparedTo(b.mm));
  if (pts.length === 0) throw new BadRequestException('Tank has no calibration chart');
  const x = D(mm);
  if (pts.length === 1) return liters(pts[0].l);
  let i = pts.findIndex((p) => p.mm.gte(x));
  if (i === -1) i = pts.length - 1;
  if (i === 0) i = 1;
  const a = pts[i - 1];
  const b = pts[i];
  if (a.mm.equals(x)) return liters(a.l);
  if (b.mm.equals(x)) return liters(b.l);
  const span = b.mm.minus(a.mm);
  const v = span.isZero() ? a.l : a.l.plus(b.l.minus(a.l).times(x.minus(a.mm)).div(span));
  return liters(Decimal.max(v, 0));
}

/** Load a tank's calibration and convert. */
export async function tankDipToLiters(tx: Tx, tankId: string, mm: DecimalLike): Promise<Decimal> {
  const rows = await tx.tankCalibration.findMany({ where: { tankId }, orderBy: { mm: 'asc' } });
  return dipToLiters(rows, mm);
}
