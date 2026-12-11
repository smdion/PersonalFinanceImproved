/** Investment returns, linked returns and the performance rollups. Pure. */
import { toNumber } from "@/lib/utils/numbers";
import { safeDivide } from "@/lib/utils/math";
import { HALF_CENT } from "@/lib/constants";

/**
 * Simple Dietz return: gainLoss / (beginBalance + netFlows/2).
 * contribs = totalContributions (employee + employer combined).
 * Returns null when denominator is zero (no capital at risk).
 */
export function computeReturn(
  beginBalance: number,
  contribs: number,
  gainLoss: number,
  distributions: number,
  fees: number = 0,
  rollovers: number = 0,
): number | null {
  const denominator =
    beginBalance + (contribs + rollovers - distributions - fees) / 2;
  return safeDivide(gainLoss, denominator, null);
}

export type ChainedReturn = {
  /** Cumulative total return across all included years: ∏(1+rᵢ) - 1 */
  cumulativeReturn: number | null;
  /** Annualized/CAGR: ∏(1+rᵢ)^(1/n) - 1, using n = number of included years */
  annualizedReturn: number | null;
  /** Count of years actually included in the chain (nulls excluded) */
  yearsIncluded: number;
};

/**
 * Chain-links per-year returns (∏(1+rᵢ)) into a cumulative and annualized (CAGR)
 * return. Null years (no capital at risk) are skipped, not 0%. Compounds Simple
 * Dietz's approximation, adding no new error.
 */
export function chainReturns(yearlyReturns: (number | null)[]): ChainedReturn {
  const usable = yearlyReturns.filter((r): r is number => r !== null);
  if (usable.length === 0) {
    return { cumulativeReturn: null, annualizedReturn: null, yearsIncluded: 0 };
  }
  const growth = usable.reduce((acc, r) => acc * (1 + r), 1);
  const cumulativeReturn = growth - 1;
  // Math.pow of a negative base with a fractional exponent is NaN — a single
  // year worse than -100% (possible when fees/distributions dominate) can
  // push growth negative. Cumulative is still well-defined; CAGR isn't.
  const annualizedReturn =
    growth < 0
      ? null
      : usable.length === 1
        ? usable[0]!
        : Math.pow(growth, 1 / usable.length) - 1;
  return { cumulativeReturn, annualizedReturn, yearsIncluded: usable.length };
}

export type AccountLike = {
  beginningBalance: string | null;
  totalContributions: string | null;
  yearlyGainLoss: string | null;
  endingBalance: string | null;
  employerContributions: string | null;
  distributions: string | null;
  fees: string | null;
  rollovers: string | null;
};

/** Sum a set of account rows into a rollup. */
export function sumAccounts(accounts: AccountLike[]) {
  let beginBal = 0,
    contribs = 0,
    gainLoss = 0,
    endBal = 0,
    employer = 0,
    distributions = 0,
    fees = 0,
    rollovers = 0;
  for (const a of accounts) {
    beginBal += toNumber(a.beginningBalance);
    contribs += toNumber(a.totalContributions);
    gainLoss += toNumber(a.yearlyGainLoss);
    endBal += toNumber(a.endingBalance);
    employer += toNumber(a.employerContributions);
    distributions += toNumber(a.distributions);
    fees += toNumber(a.fees);
    rollovers += toNumber(a.rollovers);
  }
  return {
    beginBal,
    contribs,
    gainLoss,
    endBal,
    employer,
    distributions,
    fees,
    rollovers,
  };
}

export type AccountRowLike = AccountLike & {
  performanceAccountId: number | null;
  year: number;
};

/**
 * Sums the selected accounts' rows per year in an inclusive range (sumAccounts +
 * computeReturn). Years with no matching rows are omitted, not zero.
 */
export function aggregateAccountsByYear(
  rows: AccountRowLike[],
  selectedAccountIds: Set<number>,
  yearRange: { start: number; end: number },
): Array<
  { year: number } & ReturnType<typeof sumAccounts> & {
      returnPct: number | null;
    }
> {
  const matches = (r: AccountRowLike) =>
    r.performanceAccountId != null &&
    selectedAccountIds.has(r.performanceAccountId) &&
    r.year >= yearRange.start &&
    r.year <= yearRange.end;

  const years = Array.from(
    new Set(rows.filter(matches).map((r) => r.year)),
  ).sort((a, b) => a - b);

  return years.map((year) => {
    const yearRows = rows.filter((r) => r.year === year && matches(r));
    const sums = sumAccounts(yearRows);
    const returnPct = computeReturn(
      sums.beginBal,
      sums.contribs,
      sums.gainLoss,
      sums.distributions,
      sums.fees,
      sums.rollovers,
    );
    return { year, ...sums, returnPct };
  });
}

export type AnnualRowLike = {
  beginningBalance: number;
  totalContributions: number;
  yearlyGainLoss: number;
  endingBalance: number;
  employerContributions: number;
  distributions: number;
  fees: number;
  rollovers: number;
  lifetimeGains: number;
  lifetimeContributions: number;
  lifetimeMatch: number;
};

/** Sum a set of annual rows (numeric) into a Portfolio rollup. */
export function sumAnnualRows(rows: AnnualRowLike[]) {
  let beginBal = 0,
    contribs = 0,
    gainLoss = 0,
    endBal = 0,
    employer = 0,
    distributions = 0,
    fees = 0,
    rollovers = 0,
    lifetimeGains = 0,
    lifetimeContributions = 0,
    lifetimeMatch = 0;
  for (const r of rows) {
    beginBal += r.beginningBalance;
    contribs += r.totalContributions;
    gainLoss += r.yearlyGainLoss;
    endBal += r.endingBalance;
    employer += r.employerContributions;
    distributions += r.distributions;
    fees += r.fees;
    rollovers += r.rollovers;
    lifetimeGains += r.lifetimeGains;
    lifetimeContributions += r.lifetimeContributions;
    lifetimeMatch += r.lifetimeMatch;
  }
  return {
    beginBal,
    contribs,
    gainLoss,
    endBal,
    employer,
    distributions,
    fees,
    rollovers,
    lifetimeGains,
    lifetimeContributions,
    lifetimeMatch,
  };
}

/**
 * gainLoss = ending − beginning − contributions + distributions − rollovers + fees.
 * Rollovers are principal, subtracted on both sides (the sign gives direction); a
 * tracked-account transfer goes in `rollovers` only, never also contributions.
 */
export function computeGainLoss(input: {
  endingBalance: number;
  beginningBalance: number;
  /** Employee + employer contributions combined. */
  totalContributions: number;
  distributions: number;
  rollovers: number;
  fees: number;
}): number {
  return (
    input.endingBalance -
    input.beginningBalance -
    input.totalContributions +
    input.distributions -
    input.rollovers +
    input.fees
  );
}

/** A year's money figures for one category: what `sumAccounts` returns. */
export type Rollup = ReturnType<typeof sumAccounts>;

const ROLLUP_FIELDS = [
  "beginBal",
  "contribs",
  "gainLoss",
  "endBal",
  "employer",
  "distributions",
  "fees",
  "rollovers",
] as const satisfies readonly (keyof Rollup)[];

/** Sum a year's account rows per category (`categoryOf` names each row's). */
export function rollupByCategory<T extends AccountLike>(
  rows: T[],
  categoryOf: (row: T) => string,
): Map<string, Rollup> {
  const byCategory = new Map<string, T[]>();
  for (const r of rows) {
    const cat = categoryOf(r);
    byCategory.set(cat, [...(byCategory.get(cat) ?? []), r]);
  }
  return new Map(
    Array.from(byCategory, ([cat, catRows]) => [cat, sumAccounts(catRows)]),
  );
}

/** a + b, field by field. */
export function addRollups(a: Rollup, b: Rollup): Rollup {
  const out = { ...a };
  for (const f of ROLLUP_FIELDS) out[f] = a[f] + b[f];
  return out;
}

/**
 * What an edit moved, per category: after − before. A category whose every
 * figure moved by under half a cent is left out, so an edit that changes
 * nothing (or only a label) changes no rollup.
 */
export function rollupDeltas(
  before: Map<string, Rollup>,
  after: Map<string, Rollup>,
): Map<string, Rollup> {
  const zero = sumAccounts([]);
  const deltas = new Map<string, Rollup>();
  for (const cat of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(cat) ?? zero;
    const a = after.get(cat) ?? zero;
    const d = { ...zero };
    for (const f of ROLLUP_FIELDS) d[f] = a[f] - b[f];
    if (ROLLUP_FIELDS.some((f) => Math.abs(d[f]) >= HALF_CENT))
      deltas.set(cat, d);
  }
  return deltas;
}

/**
 * A finalized year's return after its figures move by `delta`. The stored return
 * may not be reproducible, so its capital (gain ÷ return) moves only by the edit's
 * capital, weighted like `computeReturn`. No or zero stored return ⇒ recomputed.
 */
export function rebaseLockedReturn(
  prev: {
    beginningBalance: number;
    totalContributions: number;
    yearlyGainLoss: number;
    distributions: number;
    fees: number;
    rollovers: number;
    annualReturnPct: number | null;
  },
  delta: Rollup,
): number | null {
  const gain = prev.yearlyGainLoss + delta.gainLoss;
  if (
    prev.annualReturnPct == null ||
    prev.annualReturnPct === 0 ||
    prev.yearlyGainLoss === 0
  ) {
    return computeReturn(
      prev.beginningBalance + delta.beginBal,
      prev.totalContributions + delta.contribs,
      gain,
      prev.distributions + delta.distributions,
      prev.fees + delta.fees,
      prev.rollovers + delta.rollovers,
    );
  }
  const capital =
    prev.yearlyGainLoss / prev.annualReturnPct +
    delta.beginBal +
    (delta.contribs + delta.rollovers - delta.distributions - delta.fees) / 2;
  return safeDivide(gain, capital, null);
}
