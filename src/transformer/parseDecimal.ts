/**
 * Read a number the way people type it, with a decimal point or a decimal
 * comma. `parseFloat` stops at the first character it does not know, so
 * "14,5" became 14 and "10-20" became 10 without any warning. This reads the
 * whole text or returns NaN; it never cuts a value short.
 *
 *   "14.5"  "14,5"                  → 14.5
 *   "1.476,5"  "1,476.5"  "1 476,5" → 1476.5
 *   "1,476,000"  "1.476.000"        → 1476000
 *   "10-20"  "14.5 bar"  ""         → NaN
 *
 * One comma on its own is always a decimal comma, so "1,234" is 1.234. Use
 * `isAmbiguousDecimal` to tell the user about that reading.
 */
const EXPONENT = '(?:[eE][+-]?\\d+)?';
const PLAIN = new RegExp(`^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)${EXPONENT}$`);
const DECIMAL_COMMA = new RegExp(`^[+-]?\\d*,\\d+${EXPONENT}$`);
const POINT_GROUPS = /^[+-]?\d{1,3}(?:(?:\.\d{3})+,\d+|(?:\.\d{3}){2,})$/;
const COMMA_GROUPS = /^[+-]?\d{1,3}(?:(?:,\d{3})+\.\d+|(?:,\d{3}){2,})$/;
const SPACE_GROUPS = /^[+-]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$/;

export function parseDecimal(text: string): number {
  const t = text.trim().replace(/^\u2212/, '-');
  if (PLAIN.test(t)) return Number(t);
  if (DECIMAL_COMMA.test(t)) return Number(t.replace(',', '.'));
  if (POINT_GROUPS.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (COMMA_GROUPS.test(t)) return Number(t.replace(/,/g, ''));
  if (SPACE_GROUPS.test(t)) return Number(t.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
  return NaN;
}

/** True for "1,234": read as 1.234, but it may have been meant as 1234. */
export function isAmbiguousDecimal(text: string): boolean {
  return /^[-+\u2212]?[1-9]\d{0,2},\d{3}$/.test(text.trim());
}
