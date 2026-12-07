/** A percent match's rate as text: the one converter from a stored whole
 *  percent to its fraction (migration 0016 and its restore step), and the
 *  match type a profile entry resolves to. */

/** The match type whose terms are a rate: a share of each contributed dollar. */
export const PERCENT_MATCH = "percent_of_contribution";

/** A profile entry's match type: its own when it sets one (null included),
 *  else the account's, as applyContribActiveFields merges them. */
export function effectiveMatchType(
  entry: Readonly<Record<string, unknown>>,
  accountType: unknown,
): unknown {
  return Object.hasOwn(entry, "employerMatchType")
    ? entry["employerMatchType"]
    : accountType;
}

/** A numeric(p,s) column's width: p − s integer digits, s places. */
type DecimalColumn = { wholeDigits: number; places: number };
/** employer_match_rate is decimal(12,6): six integer digits, six places;
 *  employer_match_value is decimal(14,2): twelve, two places. */
const RATE_COLUMN: DecimalColumn = { wholeDigits: 6, places: 6 };
const PERCENT_COLUMN: DecimalColumn = { wholeDigits: 12, places: 2 };
/** A decimal(8,6) rate: two integer digits, six places (employer_max_match_pct,
 *  a debt's interest_rate, return_rates.rate_of_return, annual_return_pct). */
export const RATE_8_6: DecimalColumn = { wholeDigits: 2, places: 6 };
/** The prefix parseFloat reads: sign, digits, point, exponent. */
const LEADING_DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?/;

/** A whole percent as the fraction `column` stores: what parseFloat reads,
 *  its point moved in the text ("50.00" → "0.5", "1.1" → "0.011", "50%" →
 *  "0.5"). Null where parseFloat reads no finite number, or it doesn't fit. */
export function rateFromPercent(
  stored: unknown,
  column: DecimalColumn = RATE_COLUMN,
): string | null {
  return movePoint(stored, -2, column);
}

/** A rate as the whole percent a form shows and the value column keeps in
 *  step with it: "0.5" → "50", "0.035" → "3.5". */
export function percentFromRate(rate: unknown): string | null {
  return movePoint(rate, 2, PERCENT_COLUMN);
}

/** A match cap's stored rate as the whole percent a form edits ("0.07" →
 *  "7"); "" where none is set or none is read. */
export function capForForm(rate: unknown): string {
  return percentFromRate(rate) ?? "";
}

/** A typed match cap percent as the rate its column stores. */
export function capToStore(typed: string | number): string {
  return rateToStore(typed, RATE_8_6);
}

/** A typed percent as the rate `column` stores ("1.1" → "0.011"). One the
 *  column can't hold is sent as typed: the write's range check refuses it. */
export function rateToStore(
  typed: string | number,
  column: DecimalColumn = RATE_COLUMN,
): string {
  return rateFromPercent(typed, column) ?? String(typed);
}

/** rateToStore for a rate sent as a number (a JSON field, a numeric column
 *  the router takes as a number): 1.1 → 0.011, not 0.011000000000000001. */
export function rateNumberToStore(
  typed: string | number,
  column: DecimalColumn = RATE_COLUMN,
): number {
  return Number(rateToStore(typed, column));
}

/** A stored rate as the percent a form edits, read at `column`'s places as
 *  PostgreSQL reads it ("0.011000000000000001" → "1.1"); "" where none is. */
export function percentForForm(
  rate: number,
  column: DecimalColumn = RATE_COLUMN,
): string {
  return percentFromRate(rate.toFixed(column.places)) ?? "";
}

/** A number or decimal text with its point moved `places` right, worked on
 *  its digits (no float rounding). Null where parseFloat reads no finite
 *  number, or the result doesn't fit `column` once rounded to its places. */
export function movePoint(
  stored: unknown,
  places: number,
  column: DecimalColumn,
): string | null {
  const text =
    typeof stored === "number" && Number.isFinite(stored)
      ? String(stored)
      : typeof stored === "string"
        ? stored.trim()
        : "";
  const m = LEADING_DECIMAL.exec(text);
  const intPart = m?.[2] ?? "";
  const fracPart = m?.[3] ?? "";
  const read = parseFloat(text);
  if (!m || intPart + fracPart === "" || !Number.isFinite(read)) return null;
  if (read === 0) return "0"; // 1e-400 too: parseFloat reads it as 0
  // The value is digits × 10^shift: the point moves by the exponent and places.
  const digits = (intPart + fracPart).replace(/^0+/, "");
  const shift = Number(m[4] ?? 0) - fracPart.length + places;
  const at = digits.length + shift;
  const whole =
    shift >= 0 ? digits + "0".repeat(shift) : digits.slice(0, Math.max(0, at));
  const fraction =
    shift >= 0
      ? ""
      : ("0".repeat(Math.max(0, -at)) + digits.slice(Math.max(0, at))).replace(
          /0+$/,
          "",
        );
  // The column rounds to its places: all nines rounding up gain a digit.
  const kept = whole + fraction.slice(0, column.places);
  const carries = /^9+$/.test(kept) && (fraction[column.places] ?? "0") >= "5";
  if (whole.length + (carries ? 1 : 0) > column.wholeDigits) return null;
  const sign = m[1] === "-" && (whole !== "" || fraction !== "") ? "-" : "";
  return `${sign}${whole || "0"}${fraction ? `.${fraction}` : ""}`;
}
