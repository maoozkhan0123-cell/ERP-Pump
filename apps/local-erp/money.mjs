export function scaled(value, places) {
  if (typeof value !== 'string' || !new RegExp('^(0|[1-9]\\d*)(?:\\.\\d{1,' + places + '})?$').test(value)) throw new Error('Enter a valid positive decimal value');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0'));
}
export function decimal(value, places = 2) {
  const sign = value < 0n ? '-' : ''; const absolute = value < 0n ? -value : value; const scale = 10n ** BigInt(places);
  return `${sign}${absolute / scale}.${String(absolute % scale).padStart(places, '0')}`;
}
export function billAmount(quantity, rate) { return decimal((scaled(quantity, 3) * scaled(rate, 2) + 500n) / 1000n); }
