import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

/** All money/liter math goes through decimal.js — never JS floats. */
export { Decimal };
export type DecimalLike = Decimal | Prisma.Decimal | string | number | null | undefined;

export const D = (v: DecimalLike): Decimal => new Decimal(v == null || v === '' ? 0 : v.toString());

/** Round to 2dp (money). */
export const money = (v: DecimalLike): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Round to 3dp (liters). */
export const liters = (v: DecimalLike): Decimal => D(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
/** Round to 4dp (cost rates). */
export const rate4 = (v: DecimalLike): Decimal => D(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

/** Convert to Prisma.Decimal for writes. */
export const P = (v: DecimalLike): Prisma.Decimal => new Prisma.Decimal(D(v).toString());

export const sum = (vals: DecimalLike[]): Decimal => vals.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));
