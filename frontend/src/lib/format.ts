import Decimal from 'decimal.js';

export type DecLike = string | number | Decimal | null | undefined;

/** Safe Decimal constructor: null/empty/invalid → 0. Never use floats for money math. */
export function D(v: DecLike): Decimal {
  if (v instanceof Decimal) return v;
  if (v === null || v === undefined || v === '') return new Decimal(0);
  try {
    return new Decimal(typeof v === 'number' ? String(v) : String(v).replace(/,/g, '').trim() || '0');
  } catch {
    return new Decimal(0);
  }
}

export function isDecimalString(v: string) {
  return /^-?\d+(\.\d+)?$/.test(v.trim());
}

function group(fixed: string) {
  const neg = fixed.startsWith('-');
  const body = neg ? fixed.slice(1) : fixed;
  const [int, frac] = body.split('.');
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const out = frac !== undefined ? `${g}.${frac}` : g;
  return neg && !/^[0.,]+$/.test(out) ? `-${out}` : out;
}

/** PKR money with thousands separators, from the exact decimal value. */
export function fmtMoney(v: DecLike, dp = 2) {
  return group(D(v).toFixed(dp));
}

export function fmtPKR(v: DecLike) {
  return `Rs ${fmtMoney(v)}`;
}

/** Liters / quantities. */
export function fmtQty(v: DecLike, dp = 2) {
  return group(D(v).toFixed(dp));
}

export function fmtNum(v: DecLike, dp = 0) {
  return group(D(v).toFixed(dp));
}

export function sum<T>(rows: T[], get: (r: T) => DecLike) {
  return rows.reduce((acc, r) => acc.plus(D(get(r))), new Decimal(0));
}

const KHI = 'Asia/Karachi';

/** Business date (YYYY-MM-DD or UTC-midnight ISO) → DD-MM-YYYY. */
export function fmtDate(v: string | null | undefined) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (!m) return v;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Instant → DD-MM-YYYY HH:mm in Asia/Karachi. */
export function fmtDateTime(v: string | null | undefined) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KHI,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${p('day')}-${p('month')}-${p('year')} ${p('hour')}:${p('minute')}`;
}

/** Business date string YYYY-MM-DD (from a date or ISO). */
export function ymd(v: string | Date | null | undefined): string {
  if (!v) return '';
  if (typeof v === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(v);
    return m ? m[1] : '';
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: KHI, year: 'numeric', month: '2-digit', day: '2-digit' }).format(v);
}

export function todayKhi() {
  return ymd(new Date());
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function monthStart(date = todayKhi()) {
  return `${date.slice(0, 8)}01`;
}

/** Current Karachi time as a value for <input type="datetime-local">. */
export function nowLocalInput() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: KHI,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  const hh = p('hour') === '24' ? '00' : p('hour');
  return `${p('year')}-${p('month')}-${p('day')}T${hh}:${p('minute')}`;
}

/** datetime-local value (Karachi wall time, UTC+5, no DST) → ISO instant. */
export function localInputToIso(v: string) {
  return new Date(`${v}:00+05:00`).toISOString();
}

/** Dr-positive balance → "1,234.00 Dr" / "1,234.00 Cr". */
export function fmtDrCr(v: DecLike) {
  const d = D(v);
  if (d.isZero()) return '0.00';
  return `${fmtMoney(d.abs())} ${d.isNegative() ? 'Cr' : 'Dr'}`;
}
