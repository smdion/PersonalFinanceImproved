/** Why this tax bracket target, with numbers from `BracketOptimizerResult` (as on the Taxes
 *  page); shared by the advisor report and the table tooltips. Without an optimizer result
 *  (loading, Waterfall mode, under 2 candidates) it explains qualitatively. */
import type {
  BracketOptimizerResult,
  BracketOptimizerCandidate,
} from "@/lib/pure/retirement/withdrawal-bracket-optimizer";
import { formatCurrency, formatPercent } from "@/lib/utils/format";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types/index";

const RATE_EPSILON = 0.0005;

function findCandidate(
  candidates: BracketOptimizerCandidate[],
  target: number,
): BracketOptimizerCandidate | undefined {
  return candidates.find((c) => Math.abs(c.target - target) < RATE_EPSILON);
}

/** This year's `bracketRoom` (the bracket's ceiling in gross income, the year's other taxable
 *  income and the Traditional room left) and its grown `standardDeduction`. */
type BracketCeilingMathInput = NonNullable<
  EngineDecumulationYear["bracketRoom"]
> & {
  standardDeduction?: number | null;
};

/**
 * The math behind `bracketRoom.traditionalCap`: the target bracket's ceiling with the standard
 * deduction, the year's other taxable income and the room left, as routing measured them.
 * undefined without `standardDeduction`.
 */
export function describeBracketCeilingMath(
  currentTargetPercent: number,
  input?: BracketCeilingMathInput | null,
): string | undefined {
  if (!input || input.standardDeduction == null) return undefined;
  const percent = formatPercent(currentTargetPercent, 0);
  const deduction = formatCurrency(input.standardDeduction);
  const otherIncome = `Your other taxable income this year is ${formatCurrency(input.otherTaxableIncome)}: taxable Social Security, and pay in a year you still work.`;
  if (input.traditionalCap <= 0 && input.otherTaxableIncome > 0) {
    return `${otherIncome} After it and your ${deduction} standard deduction, the ${percent} bracket has no room left for Traditional withdrawals at this target.`;
  }
  const ceiling = `The ${percent} bracket's ceiling sits at about ${formatCurrency(input.incomeCeiling)} in gross income once your ${deduction} standard deduction is factored in.`;
  return input.otherTaxableIncome > 0
    ? `${ceiling} ${otherIncome} That leaves ${formatCurrency(input.traditionalCap)} for Traditional withdrawals.`
    : `${ceiling} With no other taxable income this year, the full ${formatCurrency(input.traditionalCap)} is available for Traditional withdrawals.`;
}

/** Qualitative-only fallback — the strategy's general rationale, no
 *  numbers, for when the optimizer result isn't available. */
export function describeBracketTargetQualitative(targetPct: number): string {
  return `This projection fills your Traditional withdrawals up to the ${formatPercent(
    targetPct,
    0,
  )} tax bracket before drawing from any other account. The idea: your Traditional balance will eventually be taxed one way or another — either you withdraw it (or convert it to Roth) at a rate you choose now, or the IRS forces it out later as a Required Minimum Distribution, taxed at whatever your bracket happens to be at that point (often higher, once RMDs stack on top of other income). Filling to ${formatPercent(
    targetPct,
    0,
  )} now uses up that tax bracket while you control the amount; stopping there instead of going further into the next bracket avoids paying a higher rate today for savings that may not materialize.`;
}

/** The sentence on the optimizer's pick: none (the current target ranks first), a cheaper
 *  target, or one that costs more but leaves less spending unmet. */
function recommendationSentence(
  sorted: BracketOptimizerCandidate[],
  current: BracketOptimizerCandidate,
  recommended: BracketOptimizerCandidate | undefined,
): string {
  const currentPercent = formatPercent(current.target, 0);
  if (!recommended) {
    return sorted.every((c) => current.netCost <= c.netCost)
      ? `Among the bracket targets this projection tested (your own real marginal rates), ${currentPercent} is the lowest lifetime-cost choice.`
      : `Among the bracket targets this projection tested (your own real marginal rates), ${currentPercent} scores best: every lower-cost target leaves more of your spending unmet.`;
  }
  const target = formatPercent(recommended.target, 0);
  const extraCost = recommended.netCost - current.netCost;
  return extraCost >= 0 && recommended.shortfallScore < current.shortfallScore
    ? `Among the bracket targets this projection tested, ${target} scores as the better choice: it leaves less of your spending unmet than your current ${currentPercent} target, for about ${formatCurrency(extraCost)} more over your retirement. Worth reviewing on the Taxes settings page.`
    : `Among the bracket targets this projection tested, ${target} scores as the lower-cost choice — about ${formatCurrency(-extraCost)} less over your retirement than your current ${currentPercent} target. Worth reviewing on the Taxes settings page.`;
}

/**
 * The numeric explanation: lifetime-cost difference against neighboring candidate brackets,
 * flagging when the household's setting isn't the optimizer's recommendation.
 */
export function describeBracketTargetChoice(
  optimizer: BracketOptimizerResult | null | undefined,
  currentTargetPercent: number,
  ceilingMath?: BracketCeilingMathInput | null,
): string {
  const mathSentence = describeBracketCeilingMath(
    currentTargetPercent,
    ceilingMath,
  );
  const fallback = describeBracketTargetQualitative(currentTargetPercent);
  const fallbackWithMath = mathSentence
    ? `${fallback} ${mathSentence}`
    : fallback;
  if (!optimizer || optimizer.candidates.length < 2) return fallbackWithMath;

  const sorted = [...optimizer.candidates]
    .filter((c) => !c.depleted)
    .sort((a, b) => a.target - b.target);
  if (sorted.length < 2) return fallbackWithMath;

  const current = findCandidate(sorted, currentTargetPercent);
  if (!current) return fallbackWithMath;

  // The optimizer's ranking (shortfall, then cost) picks; null keeps the current target.
  const { recommendedTarget } = optimizer;
  const recommended =
    recommendedTarget == null
      ? undefined
      : findCandidate(sorted, recommendedTarget);

  const index = sorted.indexOf(current);
  const lower = index > 0 ? sorted[index - 1] : undefined;
  const higher = index < sorted.length - 1 ? sorted[index + 1] : undefined;

  const parts: string[] = [
    `This projection fills your Traditional withdrawals up to the ${formatPercent(currentTargetPercent, 0)} tax bracket before drawing from any other account — your Traditional balance is taxed either at a rate you choose now, or later as a Required Minimum Distribution taxed at whatever bracket you're in then.`,
  ];
  if (mathSentence) parts.push(mathSentence);

  parts.push(recommendationSentence(sorted, current, recommended));

  if (lower) {
    const delta = current.netCost - lower.netCost;
    parts.push(
      delta > 0
        ? `Filling only to ${formatPercent(lower.target, 0)} instead would cost about ${formatCurrency(delta)} less in tax today, but leaves more in Traditional accounts to be taxed later — worth it only if that later rate is expected to be lower.`
        : `Filling only to ${formatPercent(lower.target, 0)} instead would leave more in Traditional accounts to be taxed later without reducing today's tax cost — this projection's own numbers show that's not worth it.`,
    );
  }

  if (higher) {
    const delta = higher.netCost - current.netCost;
    parts.push(
      delta > 0
        ? `Filling further to ${formatPercent(higher.target, 0)} would cost about ${formatCurrency(delta)} more over your retirement — the extra tax paid now isn't offset by a large enough future benefit.`
        : `Filling further to ${formatPercent(higher.target, 0)} doesn't cost meaningfully more over your retirement, but doesn't save anything either.`,
    );
  }

  return parts.join(" ");
}

/** This year's capacity in the two zero-cost discretionary tiers
 *  (`rothBasisCapacity`/`brokerageZeroLtcgCapacity`), computed before the
 *  `discretionaryWithdrawalOrder` picks which drains first. */
type DiscretionaryCapacityInput = {
  rothBasisCapacity: number;
  /** Withdrawal dollars, not LTCG gains room: adjusted for the brokerage basis ratio
   *  (see `freeDrawCapacities`). */
  brokerageZeroLtcgCapacity: number;
};

/**
 * This year's room, use and unused room in both zero-cost discretionary tiers, plus the order
 * setting. Numbers only, never a cause. undefined with no discretionary draw, or in a year the
 * RMD drew past the target (the RMD covered the need, so no room was passed over by choice).
 */
export function describeDiscretionaryCapacityMath(
  capacities: DiscretionaryCapacityInput | undefined | null,
  tierBreakdown:
    | {
        source: "roth" | "brokerage" | "hsa";
        costRate: number;
        amount: number;
      }[]
    | undefined,
  discretionaryWithdrawalOrder: "roth_first" | "brokerage_first" | undefined,
  rmdOverrodeRouting: boolean | undefined,
): string | undefined {
  if (!capacities) return undefined;
  if (rmdOverrodeRouting) return undefined;
  if (!tierBreakdown || tierBreakdown.length === 0) return undefined;

  const { rothBasisCapacity, brokerageZeroLtcgCapacity } = capacities;
  if (rothBasisCapacity <= 0 && brokerageZeroLtcgCapacity <= 0) {
    return undefined;
  }

  // Numbers only, no cause: a per-category cap can cut a draw short of capacity.
  // lint-violation-ok: `source` is a `WithdrawalSourceKind`, not an AccountCategory.
  const rothZeroUsedRaw = tierBreakdown
    .filter((t) => t.source === "roth" && t.costRate === 0)
    .reduce((s, t) => s + t.amount, 0);
  // Capped at rothBasisCapacity: a $0-cost Roth entry may be growth in the 0% bracket,
  // so "used" must not exceed the basis.
  const rothZeroUsed = Math.min(rothZeroUsedRaw, rothBasisCapacity);
  // lint-violation-ok: `source` is a `WithdrawalSourceKind`, not an AccountCategory.
  const brokerageZeroUsed = tierBreakdown
    .filter((t) => t.source === "brokerage" && t.costRate === 0)
    .reduce((s, t) => s + t.amount, 0);

  const rothUnused = Math.max(0, rothBasisCapacity - rothZeroUsed);
  const brokerageUnused = Math.max(
    0,
    brokerageZeroLtcgCapacity - brokerageZeroUsed,
  );

  const parts: string[] = [
    `You had about ${formatCurrency(rothBasisCapacity)} of tax-free Roth money and ${formatCurrency(brokerageZeroLtcgCapacity)} you could have drawn from brokerage at 0% federal tax this year.`,
    `${formatCurrency(rothZeroUsed)} came from tax-free Roth and ${formatCurrency(brokerageZeroUsed)} from brokerage.`,
  ];

  const leftovers: string[] = [];
  if (rothUnused > 0)
    leftovers.push(`${formatCurrency(rothUnused)} of tax-free Roth`);
  if (brokerageUnused > 0) {
    leftovers.push(`${formatCurrency(brokerageUnused)} of brokerage's 0% room`);
  }
  if (leftovers.length > 0) {
    parts.push(`${leftovers.join(" and ")} went unused this year.`);
  }

  const orderLabel =
    discretionaryWithdrawalOrder === "brokerage_first"
      ? "Brokerage 0% room first"
      : "Roth basis first";
  parts.push(
    `Which drains first is controlled by your Discretionary Withdrawal Order setting (currently "${orderLabel}") on the Taxes settings page.`,
  );

  return parts.join(" ");
}
