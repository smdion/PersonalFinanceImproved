/** A working year's contributions sized, before anything is credited. */
import type { resolveAccumulationConfig } from "../override-resolution";
import { yearContributionTarget, partYearBasis } from "./contribution-target";
import { routeYearSlots, yearContributionLimits } from "./contribution-slots";
import {
  asConfigured,
  heldThisPart,
  type LimitGrowth,
  partOverLimit,
} from "../contribution-projection";
import { yearContributionTotals } from "./contribution-credits";
import { roundToCents, sumBy } from "../../../utils/math";
import { fundGapYearSaving } from "./gap-year-saving";
import { withStoredAmounts } from "../maximize-rows";
import { MAX_BROKERAGE_RAMP_YEARS } from "../../../constants";
import { gapYearNeed } from "../gap-year-need";
import { oneTimeExpenseOf } from "../one-time-expenses";
import { rmdIncomeByOwner } from "./decumulation-income";
import { growYearTaxTables } from "./year-tax-tables";
import {
  fullYearSkipped,
  wagesBeforePlan,
  workingYearWages,
} from "./working-year-wages";
import type { ContributionState } from "@/lib/pure/contributions/contribution-state";
import type {
  PreYearSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/**
 * Year 0's basis, the target and employer match, the IRS limits, the routed
 * slots and their totals; in a gap year, the Portfolio saving the pay left
 * after spending funds (fundGapYearSaving). Reads the balances not at all.
 */
export function sizeYearContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: PreYearSetup,
  terms: {
    yearIndex: number;
    config: ReturnType<typeof resolveAccumulationConfig>;
    lgf: LimitGrowth;
  },
) {
  const { yearIndex } = terms;
  const {
    year,
    age,
    effectiveSalary: projectedSalary,
    effectiveSalaryByPerson: projectedSalaryByPerson,
  } = setup;
  const { input, hasPerPersonSalary, TAX_ADVANTAGED } = ctx;
  const { currentSalary } = input;
  // This year's specs: someone not at work this year has theirs zeroed.
  const specs = setup.yearSpecs ?? state.contributionSpecs;
  const route = (s: typeof specs) =>
    routeYearContributions(ctx, state, setup, { ...terms, specs: s });
  const first = route(specs);
  // Each owner's RMD and the one-time expenses: the year draws for them, gap year or not.
  const owed = rmdIncomeByOwner(ctx, state, year);
  const draws =
    setup.gapYear ||
    (owed.rmdByPerson ?? []).length > 0 ||
    oneTimeExpenseOf(input, year) > 0;
  // Neither changes as the year's saving is re-sized: the tables are grown at the first need.
  const before = wagesBeforePlan(ctx, setup);
  let tables: ReturnType<typeof growYearTaxTables> | undefined;
  // A gap year's need, from the sized year's pay and contributions before any is credited.
  const needOf = (sized: typeof first, ramp: number) => {
    const { slots, proRate } = sized;
    return gapYearNeed(ctx, {
      year,
      age,
      fraction: proRate,
      payByPerson: hasPerPersonSalary
        ? projectedSalaryByPerson
        : new Map([[input.salaryPersonId, projectedSalary]]),
      budget: state.projectedExpenses * proRate,
      spendingSource: setup.source.spendingSource,
      employeeContributions:
        roundToCents(sumBy(slots, (s) => s.employeeContrib)) + ramp,
      yearWages: workingYearWages(ctx, setup, sized, before),
      saving: fullYearSkipped(slots, proRate, sized.lateYearCut),
      tables: (tables ??= growYearTaxTables(ctx, state, year, age)),
      balances: state.balances,
      gapYear: setup.gapYear,
      owed,
    });
  };
  const firstRamp = yearRampAmount(
    yearIndex,
    input.brokerageContributionRamp,
    first.contribution,
  );
  const funded = setup.gapYear
    ? fundGapYearSaving(
        specs,
        firstRamp,
        first,
        route,
        (sized, ramp) => needOf(sized, ramp).need,
      )
    : { specs, sized: first, ramp: firstRamp, skipped: 0 };
  const contributionSpecs = funded.specs;
  const rampAmount = funded.ramp;
  const {
    useRealContributions,
    proRate,
    lateYearCut,
    targetContribution,
    contribution,
    slots,
    routeWarnings,
    specOverflow,
    rateCeilingScale,
    cappedAmounts,
    specCuts,
  } = funded.sized;
  if (funded.skipped > 0)
    routeWarnings.push(
      `${year}: $${Math.round(funded.skipped).toLocaleString()} of Portfolio saving skipped: the pay left after spending doesn't cover it, and a gap year draws for spending only.`,
    );

  const {
    totalEmployee,
    totalEmployer,
    totalRoth,
    totalTraditional,
    overflow,
    totalTaxAdvSpace,
  } = yearContributionTotals(
    slots,
    useRealContributions,
    contributionSpecs,
    specOverflow,
    state,
    projectedSalary,
    currentSalary,
    TAX_ADVANTAGED,
    year,
    age,
  );

  const gapNeed = draws ? needOf(funded.sized, rampAmount) : null;
  if (gapNeed) routeWarnings.push(...gapNeed.warnings);

  return {
    useRealContributions: Boolean(useRealContributions),
    proRate,
    lateYearCut,
    targetContribution,
    contribution,
    slots,
    routeWarnings,
    rateCeilingScale,
    totalEmployee,
    totalEmployer,
    totalRoth,
    totalTraditional,
    overflow,
    totalTaxAdvSpace,
    rampAmount,
    gapNeed,
    contributionSpecs,
    cappedAmounts,
    specCuts,
    /** Year 0's wages before the plan (`wagesBeforePlan`); 0 after year 0. */
    wagesBefore: before,
  };
}

/** A part year's basis, the target and match, the IRS limits and the routed slots, for `specs`:
 *  a working year's, or a split retirement year's work months (`workShare`, UD-02). */
export function routeYearContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: PreYearSetup,
  terms: {
    yearIndex: number;
    config: ReturnType<typeof resolveAccumulationConfig>;
    lgf: LimitGrowth;
    specs: ProjectionLoopState["contributionSpecs"];
  },
) {
  const { yearIndex, config, lgf } = terms;
  // Year 0 keeps a maximize row's stored amount: it holds this year's room.
  const contributionSpecs =
    yearIndex === 0 && terms.specs
      ? withStoredAmounts(terms.specs)
      : terms.specs;
  const {
    year,
    effectiveSalary: projectedSalary,
    effectiveSalaryByPerson: projectedSalaryByPerson,
  } = setup;
  const { input, hasPerPersonSalary, firstYearFraction } = ctx;
  const { currentSalary } = input;
  const { activeBaseYearContributions, activeBaseYearEmployerMatch } = state;

  const basis = partYearBasis(
    yearIndex,
    setup,
    activeBaseYearContributions,
    activeBaseYearEmployerMatch,
    firstYearFraction,
    contributionSpecs,
  );
  const { useRealContributions, proRate } = basis;
  const target = yearContributionTarget(ctx, state, setup, basis, {
    config,
    lgf,
    contributionSpecs,
  });
  const { targetContribution, yearEmployerMatch, personPay, contribution } =
    target;
  const { capped, yearLimits, capRun } = yearContributionLimits(
    contributionSpecs,
    year,
    input,
    lgf,
    projectedSalary,
    currentSalary,
    personPay,
    yearEmployerMatch,
    hasPerPersonSalary,
    projectedSalaryByPerson,
    useRealContributions,
    activeBaseYearContributions,
    target.employerWeight,
  );
  const cappedAmounts = capped?.capped.map((c) => c.cappedAnnual) ?? [];
  const { lateYearCut, specCuts } = basis.inYearMoney(capped?.capped ?? []);
  // Year 0 from the paycheck sizes each spec on its own capped and configured money.
  const specs = contributionSpecs ?? [];
  const held = specs.map((s, i) =>
    heldThisPart(
      useRealContributions ? s.baseAnnual : cappedAmounts[i]!,
      proRate,
      specCuts[i]!,
    ),
  );
  const overLimit = partOverLimit(
    specs,
    { year, proRate },
    specs.map((s, i) =>
      useRealContributions
        ? asConfigured(s).baseAnnual
        : capped!.capped[i]!.annual,
    ),
    held,
  );
  const { slots, routeWarnings, specOverflow, rateCeilingScale } =
    routeYearSlots(
      useRealContributions,
      activeBaseYearContributions,
      yearEmployerMatch,
      proRate,
      lateYearCut,
      yearLimits,
      config,
      contributionSpecs,
      capped,
      contribution,
      projectedSalary,
      targetContribution,
      overLimit,
    );

  return {
    useRealContributions,
    proRate,
    lateYearCut,
    targetContribution,
    contribution,
    slots,
    routeWarnings,
    specOverflow,
    rateCeilingScale,
    /** Each spec's full-year money as its IRS caps keep it, in spec order. */
    cappedAmounts,
    /** Each spec's part-year cut, in spec order (0 in a whole year). */
    specCuts,
    /** What the part holds of each spec's capped money, in spec order, and the year's cap run. */
    capsHeld: { held, capRun },
  };
}

/** The brokerage contribution ramp: $X more each year from year 1, none in a stopped year. */
function yearRampAmount(
  yearIndex: number,
  brokerageContributionRamp: ProjectionContext["input"]["brokerageContributionRamp"],
  contribution: ContributionState,
) {
  const rampYear = Math.min(yearIndex, MAX_BROKERAGE_RAMP_YEARS);
  return brokerageContributionRamp != null &&
    brokerageContributionRamp > 0 &&
    yearIndex > 0 &&
    contribution.kind !== "stopped"
    ? roundToCents(brokerageContributionRamp * rampYear)
    : 0;
}
