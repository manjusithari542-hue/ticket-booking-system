/**
 * Money is an integer count of minor units (paise for INR). Never a float,
 * never a JS `number` used for arithmetic that must reconcile. Sums stay in
 * integer minor units; only the final display divides by 100.
 *
 * A revenue report that is off by a rounding error fails the brief, so every
 * total in the system is produced by {@link sumMinor} over integers.
 */

export type Currency = "INR" | "USD";

const FRACTION_DIGITS: Record<Currency, number> = { INR: 2, USD: 2 };

/** Sum a list of integer minor-unit amounts. Throws on any non-integer. */
export function sumMinor(amounts: number[]): number {
  let total = 0;
  for (const a of amounts) {
    if (!Number.isInteger(a)) {
      throw new Error(`money amount is not an integer minor unit: ${a}`);
    }
    total += a;
  }
  return total;
}

/** Format integer minor units for display, e.g. 45000 -> "₹450.00". */
export function formatMoney(minor: number, currency: Currency = "INR"): string {
  if (!Number.isInteger(minor)) {
    throw new Error(`money amount is not an integer minor unit: ${minor}`);
  }
  const digits = FRACTION_DIGITS[currency];
  const major = minor / 10 ** digits; // display only — never fed back into math
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major);
}

/** Parse a major-unit string like "450" or "450.50" into integer minor units. */
export function toMinor(major: string | number, currency: Currency = "INR"): number {
  const digits = FRACTION_DIGITS[currency];
  const s = typeof major === "number" ? major.toString() : major.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`invalid money string: ${s}`);
  const [whole, frac = ""] = s.split(".");
  const paddedFrac = (frac + "0".repeat(digits)).slice(0, digits);
  return Number(whole) * 10 ** digits + Number(paddedFrac || "0");
}
