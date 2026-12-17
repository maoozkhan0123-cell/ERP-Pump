import { isValidDateOnly, toDateOnly } from '../src/common/dates';
import { zDate } from '../src/common/zod.pipe';
import { ReportParams } from '../src/reports/report.params';

describe('business date validation', () => {
  it('accepts a real leap day', () => {
    expect(isValidDateOnly('2028-02-29')).toBe(true);
    expect(toDateOnly('2028-02-29').toISOString()).toBe('2028-02-29T00:00:00.000Z');
  });

  it.each(['2026-02-29', '2026-02-31', '2026-13-01', '2026-00-10'])('rejects invalid calendar date %s', (value) => {
    expect(zDate.safeParse(value).success).toBe(false);
    expect(() => toDateOnly(value)).toThrow('Invalid date');
    expect(() => new ReportParams({ from: value }).date('from')).toThrow('valid date');
  });
});
