/** The decumulation year: runDecumulationYear calls its stages in order. */
import { socialSecurityForYear } from "../social-security-income";
import { retirementBrokerageBasisRatio } from "../brokerage-basis";
import { sumBy } from "../../../utils/math";
import { countPeople, countReachingAgeRule } from "@/lib/pure/household/age";
import { resolveDecumulationConfig } from "../override-resolution";
import { computeWithdrawalEligibility } from "@/lib/pure/accounts/eligibility";
import type {
  DecumulationSetup,
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";
import { yearRmdAndQcd } from "./year-rmd-qcd";
import { enforceYearRmd } from "./rmd-step";
import { reinvestYearSurplus, settleYearTax } from "./tax-settlement";
import { fundingShortfallForYear } from "./funding-shortfall";
import { distributeYearDraws, routeYearDraw } from "./year-draws";
import { yearNeed } from "./year-need";
import { growYearTaxTables } from "./year-tax-tables";
import { decumulationPortfolioContributions } from "./portfolio-contributions";
import { yearCliffChecks } from "./year-cliffs";
import { yearStartIrmaaCharge } from "./irmaa-charge";
import { creditWorkMonths, yearIncomeBesideDraw } from "./year-start";
import { closeDecumulationYear } from "./year-end";
import { decumulationYearRow } from "./decumulation-row";

/** One decumulation year, its stages in today's order; each stage's file
 *  names its decision (UD-04 in rmd-step.ts and tax-year-settlement.ts,
 *  UD-08 in tax-year-settlement.ts). Pushes the row to state.projectionByYear. */
export function runDecumulationYear(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  yearIndex: number,
  startSetup: DecumulationSetup,
): void {
  // The work months credit first (UD-02); every step reads the balances after them.
  const worked = creditWorkMonths(ctx, state, startSetup);
  const { age, year } = worked.setup;
  const { input, sortedDecumulationOverrides, indAccounts, indKey } = ctx;
  const { balances, indBalance, indBasis, brokBasis } = state;

  const { decumulationDefaults, perPersonBirthYears } = input;

  const config = resolveDecumulationConfig(
    year,
    decumulationDefaults,
    sortedDecumulationOverrides,
  );

  // Each account's penalty-free/locked split this year, computed once for
  // both routeForMode sites (the solver's estimate and the real draw), from
  // the running Roth basis the UI shows.
  const eligibility = ctx.holdsRealAccount
    ? computeWithdrawalEligibility({
        year,
        indAccounts,
        indBalance,
        indKey,
        indBasis,
      })
    : undefined;

  // Social Security reduces the need (each person's from their claim month); a
  // retired year 0 is paid its share; a split year, each earner their own retired months.
  const { ssIncome, ssIncomeByPerson } = socialSecurityForYear(
    input,
    year,
    ctx.inflation.growth(year - input.asOfDate.getFullYear()),
    worked.setup,
  );
  const rmds = yearRmdAndQcd(ctx, state, worked.setup, config);
  const { owed, qcd, rmdFloor } = rmds;
  const taxRates = decumulationDefaults.distributionTaxRates;
  const tables = growYearTaxTables(ctx, state, year, age);
  // The Portfolio parts' RMD is taken next: every later step reads the balances after it.
  const start = { ...worked, taxRates, tables, ssIncome };
  const { setup, pay } = yearIncomeBesideDraw(ctx, state, start, rmds);

  // This year's retirement withdrawals' basis ratio: the Retirement
  // brokerages' own (start of year), for the estimate, ranking and tax.
  const retirementBasisRatio = retirementBrokerageBasisRatio(
    indAccounts,
    indKey,
    indBalance,
    brokBasis,
  );

  // Retirement money only (PreYearSetup.retirementBalance): Portfolio-
  // parented Traditional money is never withdrawn for spending, so it can't
  // be part of the estimate.
  const retirementPreTax =
    balances.preTax - sumBy(Object.values(setup.nonRetirement.trad), (v) => v);
  const estTraditionalPortion =
    setup.retirementBalance > 0
      ? Math.max(0, retirementPreTax) / setup.retirementBalance
      : 0;

  const personsAge65Plus = countReachingAgeRule(
    perPersonBirthYears,
    age,
    "medicare",
    year,
  );
  const thisYear: DecumulationYear = {
    year,
    age,
    setup,
    config,
    eligibility,
    taxRates,
    tables,
    ssIncome,
    personsAge65Plus,
    personsUnder65: countPeople(perPersonBirthYears) - personsAge65Plus,
    retirementBasisRatio,
    ssIncomeByPerson,
    estTraditionalPortion,
    priorYearEndTradBalance: state.priorYearEndTradBalance,
  };
  const irmaa = yearStartIrmaaCharge(ctx, state, thisYear);
  const need = yearNeed(ctx, state, thisYear, { irmaa, pay, rmdFloor });
  const route = routeYearDraw(ctx, state, thisYear, need, rmdFloor);
  const rmd = enforceYearRmd(ctx, state, thisYear, route, owed, qcd);
  const drawn = distributeYearDraws(ctx, state, thisYear, { route, rmd });
  const drawnFlow = { need, route, rmd, drawn };
  const taxed = settleYearTax(ctx, state, thisYear, drawnFlow);
  const flow = { ...drawnFlow, ...taxed };
  const cliffs = yearCliffChecks(ctx, state, thisYear, flow, irmaa);
  const shortfall = fundingShortfallForYear(state, thisYear, flow, cliffs);
  const settle = reinvestYearSurplus(ctx, state, flow, shortfall);
  const contributions = decumulationPortfolioContributions(
    ctx,
    state,
    yearIndex,
  );
  const yearFlow = { ...flow, contributions };
  const closed = closeDecumulationYear(ctx, state, thisYear, yearFlow);

  state.projectionByYear.push(
    decumulationYearRow(ctx, state, thisYear, yearFlow, {
      owed,
      qcd,
      settle,
      shortfall,
      cliffs,
      closed,
    }),
  );
}
