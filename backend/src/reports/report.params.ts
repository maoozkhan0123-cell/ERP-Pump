import { BadRequestException } from '@nestjs/common';
import { isValidDateOnly, todayPk, toDateOnly } from '../common/dates';

/** Typed access to report query-string parameters with validation and sensible defaults. */
export class ReportParams {
  constructor(public readonly raw: Record<string, unknown>) {}

  str(key: string): string | undefined {
    const v = this.raw[key];
    if (Array.isArray(v)) return this.strOf(v[0]);
    return this.strOf(v);
  }

  private strOf(v: unknown): string | undefined {
    if (v == null) return undefined;
    const s = String(v).trim();
    return s ? s : undefined;
  }

  required(key: string, label: string): string {
    const v = this.str(key);
    if (!v) throw new BadRequestException(`${label} is required`);
    return v;
  }

  /** Date-only param ("YYYY-MM-DD"), or undefined when absent. */
  date(key: string): Date | undefined {
    const v = this.str(key);
    if (!v) return undefined;
    if (!isValidDateOnly(v)) throw new BadRequestException(`${key} must be a valid date in YYYY-MM-DD format`);
    return toDateOnly(v);
  }

  /** Period end: `to`, default today (Asia/Karachi). */
  get to(): Date {
    return this.date('to') ?? todayPk();
  }

  /** Period start: `from`, default the first day of the `to` month. */
  get from(): Date {
    const f = this.date('from');
    const to = this.to;
    const from = f ?? new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
    if (from.getTime() > to.getTime()) throw new BadRequestException('from date cannot be after to date');
    return from;
  }

  /** Point-in-time date: `asOf` (or `to`), default today. */
  get asOf(): Date {
    return this.date('asOf') ?? this.date('to') ?? todayPk();
  }

  bool(key: string): boolean {
    const v = this.str(key);
    return v === 'true' || v === '1' || v === 'yes';
  }
}
