import type { Preferences } from '@/types/preferences';
import Decimal from 'decimal.js';
export function money(value: string | number, currency?: string, overrides?: Partial<Preferences>) {
  try {
    const formatting = { ...preferences, ...overrides };
    const amount = new Decimal(value || 0);
    if (!amount.isFinite()) return '—';
    const [whole, fraction] = amount.abs().toFixed(2).split('.');
    const selected = currency ?? formatting.currency ?? 'INR';
    const code = /^[A-Za-z]{3}$/.test(selected) ? selected.toUpperCase() : 'INR';
    const parts = new Intl.NumberFormat(formatting.language ?? 'en-IN', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).formatToParts(
      amount.isNegative() && !amount.isZero()
        ? BigInt(whole) === 0n
          ? -0
          : -BigInt(whole)
        : BigInt(whole),
    );
    return parts
      .map((p) =>
        p.type === 'fraction'
          ? new Intl.NumberFormat(formatting.language ?? 'en-IN', {
              useGrouping: false,
              minimumIntegerDigits: 2,
            }).format(BigInt(fraction))
          : p.value,
      )
      .join('');
  } catch {
    return '—';
  }
}
let preferences: Partial<Preferences> = {
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  language: 'en-IN',
  dateFormat: 'dd MMM yyyy',
};
export function configureFormatting(value: Partial<Preferences>) {
  preferences = { ...preferences, ...value };
}
export function dateText(value: string | Date | null, overrides?: Partial<Preferences>) {
  if (!value) return '—';
  const options = { ...preferences, ...overrides };
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T00:00:00\.000Z)?$/.test(value);
  const parts = new Intl.DateTimeFormat(options.language ?? 'en-IN', {
    calendar: 'gregory',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: dateOnly ? 'UTC' : (options.timezone ?? 'Asia/Kolkata'),
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const month = new Intl.DateTimeFormat(options.language ?? 'en-IN', {
    calendar: 'gregory',
    month: 'short',
    timeZone: dateOnly ? 'UTC' : (options.timezone ?? 'Asia/Kolkata'),
  }).format(new Date(value));
  return (options.dateFormat ?? 'dd MMM yyyy')
    .replace('yyyy', values.year)
    .replace('MMM', month)
    .replace('MM', values.month)
    .replace('dd', values.day);
}
export const today = (timezone = preferences.timezone ?? 'Asia/Kolkata') =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
const small = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(n: bigint): string {
  if (n < 20n) return small[Number(n)];
  if (n < 100n) return `${tens[Number(n / 10n)]} ${small[Number(n % 10n)]}`.trim();
  for (const [value, label] of [
    [10000000n, 'Crore'],
    [100000n, 'Lakh'],
    [1000n, 'Thousand'],
    [100n, 'Hundred'],
  ] as const) {
    if (n >= value) return `${words(n / value)} ${label} ${words(n % value)}`.trim();
  }
  return '';
}
export function amountInWords(amount: string, currency = 'INR') {
  const d = new Decimal(amount).toDecimalPlaces(2);
  const [whole, fraction] = d.abs().toFixed(2).split('.');
  return `${d.isNegative() ? 'Minus ' : ''}${currency === 'INR' ? 'Rupees' : currency} ${words(BigInt(whole)) || 'Zero'}${Number(fraction) ? ` and ${words(BigInt(fraction))} ${currency === 'INR' ? 'Paise' : 'Cents'}` : ''} Only`;
}
