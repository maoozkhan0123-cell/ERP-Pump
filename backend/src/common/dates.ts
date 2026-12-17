/** Business-date helpers. Timezone: Asia/Karachi (UTC+5, no DST). */
import { BadRequestException } from '@nestjs/common';
const PKT_OFFSET_MIN = 5 * 60;

/** Check calendar dates without letting JavaScript roll invalid days into the next month. */
export function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Parse "YYYY-MM-DD" or ISO into a UTC-midnight Date suitable for @db.Date columns. */
export function toDateOnly(v: string | Date): Date {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) throw new BadRequestException('Invalid date');
    const pk = new Date(v.getTime() + PKT_OFFSET_MIN * 60000);
    return new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate()));
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) {
    if (!isValidDateOnly(m[0])) throw new BadRequestException(`Invalid date: ${v}`);
    const date = new Date(0);
    date.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
    date.setUTCHours(0, 0, 0, 0);
    return date;
  }
  const parsed = new Date(v);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`Invalid date: ${v}`);
  return toDateOnly(parsed);
}

/** Today's business date in Pakistan time. */
export const todayPk = (): Date => toDateOnly(new Date());

/** "YYYY-MM-DD" string for a date-only value. */
export const ymd = (d: Date): string => d.toISOString().slice(0, 10);

/** "DD-MM-YYYY" for display/reports. */
export const dmy = (d: Date): string => {
  const s = ymd(d);
  return `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
};

/** Combine a business date and "HH:MM" (Pakistan local) into an absolute instant. */
export function pkDateTime(businessDate: Date, hhmm: string, addDays = 0): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const base = Date.UTC(businessDate.getUTCFullYear(), businessDate.getUTCMonth(), businessDate.getUTCDate() + addDays, h, m);
  return new Date(base - PKT_OFFSET_MIN * 60000);
}

export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86400000);
