// Rule version 1: observed liters, three decimal places, no binary float arithmetic.
export const RULE_VERSION = 'wet-stock/1';
const SCALE = 1000n;

export function parseLiters(value, name = 'liters') {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(?:\.\d{1,3})?$/.test(value)) {
    throw new TypeError(`${name} must be a nonnegative decimal string with at most three places`);
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(3, '0'));
}

export function formatLiters(scaled) {
  const sign = scaled < 0n ? '-' : '';
  const absolute = scaled < 0n ? -scaled : scaled;
  return `${sign}${absolute / SCALE}.${String(absolute % SCALE).padStart(3, '0')}`;
}

function roundedRatio(numerator, denominator, places) {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  const sign = numerator < 0n ? '-' : '';
  const absolute = numerator < 0n ? -numerator : numerator;
  const factor = 10n ** BigInt(places);
  const scaled = (absolute * factor * 100n * 2n + denominator) / (2n * denominator);
  const whole = scaled / factor;
  const decimal = String(scaled % factor).padStart(places, '0');
  return `${sign}${whole}.${decimal}`;
}

export function meterSales({ opening, closing, approvedTests = '0', approvedNonSale = '0', rolloverModulus = null, rolloverApproved = false }) {
  const start = parseLiters(opening, 'opening');
  const end = parseLiters(closing, 'closing');
  let gross = end - start;
  if (gross < 0n) {
    if (!rolloverApproved || rolloverModulus === null) throw new RangeError('decreasing meter requires approved rollover and modulus');
    const modulus = parseLiters(rolloverModulus, 'rolloverModulus');
    if (modulus <= start || modulus <= end) throw new RangeError('invalid rollover modulus');
    gross = modulus - start + end;
  }
  const tests = parseLiters(approvedTests, 'approvedTests');
  const nonSale = parseLiters(approvedNonSale, 'approvedNonSale');
  const net = gross - tests - nonSale;
  if (net < 0n) throw new RangeError('non-sale movement exceeds gross meter movement');
  return { grossLiters: formatLiters(gross), netSaleLiters: formatLiters(net) };
}

const FIELDS = [
  'opening', 'verifiedReceipts', 'transfersIn', 'returnsIn', 'netDispenserSales',
  'unmeteredDirectSales', 'transfersOut', 'approvedTestsOut', 'approvedOtherIssues', 'physicalClosing'
];

export function reconcile(input) {
  if (input === null || typeof input !== 'object') throw new TypeError('input must be an object');
  if (input.hasUnknownTestDisposition) throw new RangeError('unclassified meter test blocks reconciliation');
  const v = Object.fromEntries(FIELDS.map((field) => [field, parseLiters(input[field] ?? '0', field)]));
  if (input.physicalClosing === undefined) throw new RangeError('physicalClosing is required');
  const book = v.opening + v.verifiedReceipts + v.transfersIn + v.returnsIn
    - v.netDispenserSales - v.unmeteredDirectSales - v.transfersOut - v.approvedTestsOut - v.approvedOtherIssues;
  if (book < 0n) throw new RangeError('book closing cannot be negative');
  const variance = v.physicalClosing - book;
  const throughput = v.netDispenserSales + v.unmeteredDirectSales + v.approvedTestsOut + v.approvedOtherIssues;
  const absVariance = variance < 0n ? -variance : variance;
  const literLimit = input.warningLiters === undefined ? null : parseLiters(input.warningLiters, 'warningLiters');
  const percentLimit = input.warningPercent === undefined ? null : parsePercent(input.warningPercent);
  const literBreach = literLimit !== null && absVariance > literLimit;
  // percentLimit is scaled to four decimal places; compare without rounding the result.
  const percentBreach = percentLimit !== null && throughput > 0n
    && absVariance * 100n * 10000n > throughput * percentLimit;
  return {
    ruleVersion: RULE_VERSION,
    bookClosing: formatLiters(book),
    physicalClosing: formatLiters(v.physicalClosing),
    varianceLiters: formatLiters(variance),
    throughputLiters: formatLiters(throughput),
    variancePercent: throughput === 0n ? null : roundedRatio(variance, throughput, 4),
    needsReview: literBreach || percentBreach
  };
}

function parsePercent(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(?:\.\d{1,4})?$/.test(value)) {
    throw new TypeError('warningPercent must be a nonnegative decimal string with at most four places');
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
}
