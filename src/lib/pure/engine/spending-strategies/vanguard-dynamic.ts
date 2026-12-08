/**
 * Vanguard Dynamic (Floor & Ceiling), Morningstar Method 8: a base percentage of
 * balance, with a ceiling and floor on year-over-year changes in real spending.
 * SWR: 4.7% (40/60 portfolio, 90% success, 30 years).
 */
import { roundToCents } from "../../../utils/math";
import type {
  SpendingStrategyInput,
  SpendingStrategyResult,
  VanguardDynamicParams,
} from "../types/spending-strategy";

export function applyVanguardDynamic(
  params: VanguardDynamicParams | Record<string, number | boolean>,
  input: SpendingStrategyInput,
): SpendingStrategyResult {
  const { portfolioBalance, crossYearState } = input;
  const { basePercent, ceilingPercent, floorPercent } =
    params as VanguardDynamicParams;

  const raw = portfolioBalance * basePercent;

  // First decumulation year: no prior spending to clamp against
  if (crossYearState.priorYearSpending === null) {
    const spending = roundToCents(raw);
    return {
      projectedExpenses: spending,
      amountKind: "portfolio_withdrawal",
      action: null,
      updatedState: { priorYearSpending: spending },
    };
  }

  // Vanguard's real-spending rule in dollars: the percentage of the prior year-end
  // balance, held between last year's spending −floor and +ceiling, then
  // raised by this year's inflation.
  const prior = crossYearState.priorYearSpending;
  const ceiling = prior * (1 + ceilingPercent);
  const yoyFloor = prior * (1 - floorPercent);

  let action: string | null = null;
  let atLastYearsPrices = raw;

  if (raw > ceiling) {
    atLastYearsPrices = ceiling;
    action = "ceiling_applied";
  } else if (raw < yoyFloor) {
    atLastYearsPrices = yoyFloor;
    action = "floor_applied";
  }

  const spending = roundToCents(atLastYearsPrices * (1 + input.cpiInflation));

  return {
    projectedExpenses: spending,
    amountKind: "portfolio_withdrawal",
    action,
    updatedState: { priorYearSpending: spending },
  };
}
