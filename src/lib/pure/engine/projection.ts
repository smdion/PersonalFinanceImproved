/**
 * Contribution/distribution engine: projects accumulation and decumulation in one pass with
 * per-year sticky-forward overrides. Year logic lives in projection-year-handlers/.
 */
import type {
  EngineDecumulationYear,
  EngineYearProjection,
  ProjectionInput,
  ProjectionResult,
} from "./types/projection-result";
import { roundToCents } from "../../utils/math";
import { yearlyRate } from "./yearly-rate";
import { validateEngineInputs } from "./input-validation";
import { coverNegativeParts, type UncoveredPart } from "./opening-cover";
import { resolveDecumulationConfig } from "./override-resolution";
import { buildProjectionContext } from "./projection-year-handlers/context";
import { resolveLumpSums } from "./lump-sum-targets";
import { buildProjectionState } from "./projection-year-handlers/state";
import { runPreYearSetup } from "./projection-year-handlers/pre-year-setup";
import { isWorkingYear } from "./projection-year-handlers/year-phase";
import { yearShares } from "./projection-year-handlers/stated-need";
import { runAccumulationYear } from "./projection-year-handlers/accumulation-year";
import { runDecumulationYear } from "./projection-year-handlers/decumulation-year";

// ---------------------------------------------------------------------------
// Main engine
// ---------------------------------------------------------------------------

/** The note for an account's money below $0 that its own kind of account
 *  couldn't cover. */
function uncoveredPartNote({ name, amount }: UncoveredPart): string {
  return `${name} is saved below $0, and the other accounts of its type in the same Retirement or Portfolio group can't cover $${amount.toFixed(2)} of it, so the projection counts that $${amount.toFixed(2)} as $0.`;
}

/** The planned brokerage withdrawals dated outside the projected working
 *  years: only a working year draws one. */
function undrawnWithdrawals(
  withdrawals: ProjectionInput["brokerageWithdrawals"],
  years: readonly EngineYearProjection[],
) {
  const working = new Set(
    years.filter((y) => y.phase === "accumulation").map((y) => y.year),
  );
  return (withdrawals ?? []).filter((w) => !working.has(w.year));
}

/** The plan's retirement years that spend (UD-01): a retired year 0 past mid-December has no
 *  share of its year left, so it isn't one. Yearly statistics over retirement read these. */
export function spendingYears(years: readonly EngineYearProjection[]) {
  return years.filter(
    (y): y is EngineDecumulationYear =>
      y.phase === "decumulation" && (y.proRateFraction ?? 1) > 0,
  );
}

/** The first of them: the sustainable withdrawal, the stated need, Coast FIRE's first-year
 *  check and the strategies' year-1 figures all read this year. */
export const firstSpendingYear = (years: readonly EngineYearProjection[]) =>
  spendingYears(years)[0];

/** What a plan year saves, employer money included, and when it goes in: a working year's
 *  through the year, a split retirement year's work months' at its start. Null: none saves. */
export function yearSaving(
  y: EngineYearProjection,
): { amount: number; credited: "throughYear" | "atStart" } | null {
  if (y.phase === "accumulation")
    return {
      amount: y.totalEmployee + y.totalEmployer,
      credited: "throughYear",
    };
  if (y.workShare === undefined) return null;
  const saved = y.workContributions;
  const amount = saved ? saved.employee + saved.employer : 0;
  return { amount, credited: "atStart" };
}

export function calculateProjection(
  givenInput: ProjectionInput,
): ProjectionResult {
  const warnings: string[] = [];
  const validated = validateEngineInputs(givenInput, warnings);
  // Every reader of the opening money reads it covered (no part below $0).
  const opening = coverNegativeParts(givenInput.individualAccounts);
  const input = { ...givenInput, individualAccounts: opening.parts };
  warnings.push(...opening.uncovered.map(uncoveredPartNote));

  // Warn if percentage mode is selected but no withdrawal splits are configured
  if (
    input.decumulationDefaults.withdrawalRoutingMode === "percentage" &&
    !input.decumulationDefaults.withdrawalSplits
  ) {
    warnings.push(
      "Percentage withdrawal mode selected but no withdrawal splits configured — each year is drawn from every account in proportion to what each can give. Configure splits in Retirement settings.",
    );
  }

  // A stored row without the overlay switch (no converter reached it) reads as on.
  if (
    input.decumulationDefaults.distributionTaxRates.rothBracketOverlay === null
  )
    warnings.push(
      "Your saved retirement settings have no Roth bracket overlay setting, so it was read as on, as earlier versions ran it.",
    );

  // Build immutable context (with each lump sum's target) and mutable state
  const lumpSums = resolveLumpSums(input);
  const ctx = {
    ...buildProjectionContext(input, validated),
    lumpSumTargets: lumpSums.targets,
  };

  // Date/age boundary validation: retired from year 0, with none of it worked.
  if (
    !isWorkingYear(input, input.asOfDate.getFullYear()) &&
    yearShares(false, 0, ctx).workShare === 0
  ) {
    warnings.push(
      `Retirement year (${input.retirementYear}) is this year or earlier — entire projection will be in decumulation.`,
    );
  }
  if (input.retirementYear > input.projectionEndYear) {
    warnings.push(
      `Retirement year (${input.retirementYear}) is beyond the projection's end (${input.projectionEndYear}) — retirement phase will never be reached.`,
    );
  }

  const state = buildProjectionState(input, ctx);

  // Main projection loop
  for (let y = 0; y < ctx.yearsToProject; y++) {
    const setup = runPreYearSetup(ctx, state, y);

    if (setup.isAccumulation) {
      runAccumulationYear(ctx, state, y, setup);
    } else {
      runDecumulationYear(ctx, state, y, setup);
    }
  }

  const undrawn = undrawnWithdrawals(
    input.brokerageWithdrawals,
    state.projectionByYear,
  );

  // Sustainable withdrawal at retirement, a rate a year: the first year that spends, its
  // `targetWithdrawal` (tax-grossed need before RMDs force more) over its share of the year.
  const spends = firstSpendingYear(state.projectionByYear);
  const sustainableWithdrawal = spends
    ? roundToCents(yearlyRate(spends.targetWithdrawal, spends.proRateFraction))
    : // Decumulation never reached in the window: no strategy ran, so use
      // the `balance × withdrawalRate` reference figure ($0 if missing).
      roundToCents(
        (state.projectionByYear.find((p) => p.year === input.retirementYear)
          ?.retirementBalance ?? 0) *
          resolveDecumulationConfig(
            input.retirementYear,
            input.decumulationDefaults,
            ctx.sortedDecumulationOverrides,
          ).withdrawalRate,
      );

  return {
    projectionByYear: state.projectionByYear,
    firstOverflowYear: state.firstOverflowYear,
    firstOverflowAge: state.firstOverflowAge,
    firstOverflowAmount: state.firstOverflowAmount,
    retirementDepletionYear: state.retirementDepletionYear,
    retirementDepletionAge: state.retirementDepletionAge,
    sustainableWithdrawal,
    firstDecumulationYearStatedNeed: state.firstDecumulationYearStatedNeed,
    accountDepletions: state.accountDepletions,
    ...(undrawn.length > 0 ? { undrawnBrokerageWithdrawals: undrawn } : {}),
    warnings,
    holdsRealAccount: ctx.holdsRealAccount,
    unresolvedLumpSums: lumpSums.unresolved,
  };
}
