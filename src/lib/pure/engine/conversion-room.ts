/** A Roth conversion's room this year: the bracket target it fills to and the income under that target's top. */
import { roundToCents } from "../../utils/math";
import { incomeCapForMarginalRate } from "./tax-estimation";
import type { WithholdingBracket } from "./tax-estimation";
import { getAllCategories } from "../../config/account-types";
import type {
  AccountBalances,
  TaxBuckets,
} from "../accounts/account-balances.types";
import type { NonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type { ConversionIncome } from "./conversion-income";
import { largestFitting } from "./conversion-tax";

/** The Traditional money a conversion can draw on: the pre-tax balance less Portfolio-parented
 *  Traditional, which isn't retirement money. */
export function convertiblePreTax(
  balances: Pick<TaxBuckets, "preTax">,
  accountBalance: AccountBalances,
  nonRetirement: NonRetirementExclusion,
): number {
  const excluded = getAllCategories().reduce((sum, category) => {
    if (accountBalance[category].structure !== "roth_traditional") return sum;
    return sum + nonRetirement.trad[category];
  }, 0);
  return roundToCents(balances.preTax - excluded);
}

/** A conversion rate (`conversionRate`) of 0 turns conversions off; a bracket target of 0 the
 *  conversion falls back to is the 0% band, as for withdrawals (Q-conversion-zero-2).
 *  Routing's reservation and the conversion both read this. */
export const conversionOff = (rate: number | undefined) => rate === 0;

/** The conversion's own rate: the year's `rothConversionTarget`, else the plan's. */
export const conversionRate = (
  config: { rothConversionTarget?: number },
  taxRates: { rothConversionTarget?: number },
) => config.rothConversionTarget ?? taxRates.rothConversionTarget;

/** What routing's conversion reservation reads, as `performRothConversion` resolves it: the
 *  target (the rate, else the bracket target; the year's first), whether the year converts
 *  (`conversionOff` on the rate), and the Traditional it can draw on before this year's draws. */
export function conversionRoutingInputs(
  config: { rothConversionTarget?: number; rothBracketTarget?: number },
  taxRates: {
    enableRothConversions?: boolean;
    rothConversionTarget?: number;
    rothBracketTarget?: number;
  },
  source: Readonly<Parameters<typeof convertiblePreTax>>,
) {
  const rate = conversionRate(config, taxRates);
  const conversionTarget =
    rate ?? config.rothBracketTarget ?? taxRates.rothBracketTarget;
  return {
    conversionTarget,
    conversionsEnabled: taxRates.enableRothConversions && !conversionOff(rate),
    conversionSource: convertiblePreTax(...source),
  };
}

interface ConversionRoomInput {
  /** Conversions on: the household's own target's room is the floor under smoothing's. */
  enableRothConversions: boolean | undefined;
  /** The conversion rate (`conversionRate`; never 0 here: 0 opts out before). */
  configTarget: number | undefined;
  rothBracketTarget: number | undefined;
  yearTaxableIncome: number;
  /** The income a conversion adds, the benefits it makes taxable included. */
  income: Pick<ConversionIncome, "ordinary" | "within">;
  /** The gains a conversion's tax sale realizes (`conversionSaleGains`); the benefits they make
   *  taxable fill the band too (`income.ordinary`), the gains themselves are taxed above it. */
  saleGainsAt: ((conversion: number) => number) | undefined;
  taxBrackets: WithholdingBracket[];
  standardDeduction?: number;
  /** This year's RMD-smoothing minimum; positive raises the target up to the ceiling. */
  rmdSmoothingTarget?: number;
  rmdSmoothingMaxBracketTarget?: number;
}

/** The conversion that fills the target's room, in cents (≥ 0); with smoothing, the smoothing
 *  target within that room, or the household's own room when larger. Null when there is no
 *  target at all. */
export function conversionRoomFor(input: ConversionRoomInput): number | null {
  const {
    yearTaxableIncome,
    income,
    saleGainsAt,
    taxBrackets,
    standardDeduction,
    rmdSmoothingTarget,
    rmdSmoothingMaxBracketTarget,
  } = input;
  const ordinaryAdded = (c: number) =>
    income.ordinary(c, saleGainsAt ? saleGainsAt(c) : 0);
  const ownTarget = input.configTarget ?? input.rothBracketTarget;
  let conversionTarget = ownTarget;
  if (rmdSmoothingTarget !== undefined && rmdSmoothingTarget > 0) {
    // The lowest marginal rate whose cap fits this year's income plus the
    // smoothing target (incomeCapForMarginalRate over each bracket, in
    // order). The top bracket's cap is Infinity, so some rate always fits.
    const neededIncome = yearTaxableIncome + ordinaryAdded(rmdSmoothingTarget);
    let minimumRateNeeded: number | undefined;
    for (const b of taxBrackets) {
      if (
        incomeCapForMarginalRate(b.rate, taxBrackets, standardDeduction) >=
        neededIncome
      ) {
        minimumRateNeeded = b.rate;
        break;
      }
    }
    if (minimumRateNeeded != null) {
      // Can only RAISE the effective ceiling above whatever the household
      // already configured, never lower it -- a household already above
      // rmdSmoothingMaxBracketTarget keeps their own higher target.
      const effectiveCeiling = Math.max(
        conversionTarget ?? -Infinity,
        rmdSmoothingMaxBracketTarget ?? -Infinity,
      );
      conversionTarget = Math.min(
        Math.max(conversionTarget ?? -Infinity, minimumRateNeeded),
        effectiveCeiling,
      );
    }
  }
  if (conversionTarget == null) return null;

  const roomUnder = (target: number) => {
    const limit = roundToCents(
      Math.max(
        0,
        incomeCapForMarginalRate(target, taxBrackets, standardDeduction) -
          yearTaxableIncome,
      ),
    );
    // The sale's benefits only add income, so the room is at most the conversion's alone; the top
    // bracket's room has no top to search below.
    const alone = income.within(limit);
    if (!saleGainsAt || !Number.isFinite(alone)) return alone;
    const fits = (c: number) => ordinaryAdded(c) <= limit;
    return fits(alone) ? alone : largestFitting(alone, fits);
  };
  const room = roomUnder(conversionTarget);
  if (rmdSmoothingTarget === undefined || rmdSmoothingTarget <= 0) return room;
  // Smoothing converts its own target, up to income + target in a raised
  // bracket (never that bracket's top); a household converting on its own
  // keeps its own room as the floor.
  const ownRoom =
    input.enableRothConversions && ownTarget != null ? roomUnder(ownTarget) : 0;
  return Math.max(ownRoom, Math.min(rmdSmoothingTarget, room));
}
