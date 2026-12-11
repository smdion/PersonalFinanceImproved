import {
  followDrawsOnCopies,
  groupBasisRatio,
  saleForNet,
  sellAtCost,
} from "../brokerage-basis";
import type { BrokerageDraw } from "../types/year-overrides";
import { roundToCents } from "../../../utils/math";
import { DEFAULT_TAX_RATE_BROKERAGE } from "../../../constants";
import {
  distributeGoalWithdrawal,
  goalFundingAccounts,
  goalFundingBalance,
} from "../individual-accounts/withdrawals";
import { runGapYearDraw } from "../gap-year-draw";
import type { GapYearNeed } from "../gap-year-need";
import { refreshViews } from "./settle";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** A gap year's spending and any year's RMDs, drawn from the accounts before growth. */
export function yearGapDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  gapNeed: GapYearNeed | null,
  routeWarnings: string[],
) {
  const gapRun = gapNeed ? runGapYearDraw(ctx, state, gapNeed) : null;
  if (gapRun) routeWarnings.push(...gapRun.warnings);
  return { gapRun, gapDraw: gapRun?.draw ?? null };
}

/** One draw from the Portfolio brokerages after growth: at most what they hold, priced at
 *  their basis. A goal's draw (`afterTax`) is sized so the goal gets its target after the
 *  gain's tax. The next draw reads the refreshed totals. */
function drawPortfolioBrokerage(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  wanted: number,
  afterTax: boolean,
): BrokerageDraw {
  const { indAccounts, indKey } = ctx;
  const { indBalance, brokBasis } = state;
  const ledger = [indAccounts, indKey, indBalance, brokBasis] as const;
  const basisRatio = groupBasisRatio(
    goalFundingAccounts(indAccounts),
    indKey,
    indBalance,
    brokBasis,
  );
  const rates = ctx.input.decumulationDefaults.distributionTaxRates;
  const rate = rates?.brokerage ?? DEFAULT_TAX_RATE_BROKERAGE;
  const sale = afterTax ? saleForNet(wanted, basisRatio ?? 1, rate) : wanted;
  const drawAmount = roundToCents(
    Math.min(sale, goalFundingBalance(indAccounts, indKey, indBalance)),
  );
  if (drawAmount <= 0 || basisRatio === undefined)
    return { amount: 0, basisPortion: 0, gainsPortion: 0, taxCost: 0 };
  const { basisPortion, gainsPortion } = sellAtCost(drawAmount, basisRatio);
  const taxCost = roundToCents(gainsPortion * rate);
  const drawn = followDrawsOnCopies(...ledger, (p) =>
    distributeGoalWithdrawal(drawAmount, indAccounts, indKey, p),
  );
  drawn.land();
  refreshViews(ctx, state);
  return { amount: drawAmount, basisPortion, gainsPortion, taxCost };
}

/** This working year's planned brokerage withdrawals, then each brokerage
 *  goal's draw by priority, all from Portfolio money; a goal that nets under its target warns. */
export function brokerageGoalDraws(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: number,
  routeWarnings: string[],
) {
  const brokerageWithdrawals = (ctx.input.brokerageWithdrawals ?? [])
    .filter((w) => w.year === year)
    .map((w) => ({
      id: w.id,
      ...(w.label ? { label: w.label } : {}),
      requested: w.amount,
      ...drawPortfolioBrokerage(ctx, state, w.amount, false),
    }));
  const yearGoals = ctx.brokerageGoalsByYear.get(year) ?? [];
  const goalWithdrawals = yearGoals.map((goal) => {
    const draw = drawPortfolioBrokerage(ctx, state, goal.targetAmount, true);
    const net = roundToCents(draw.amount - draw.taxCost);
    if (draw.amount <= 0 || net < goal.targetAmount)
      routeWarnings.push(
        `Brokerage goal "${goal.name}" ${draw.amount > 0 ? "part-funded" : "unfunded"} — insufficient balance`,
      );
    return { goalId: goal.id, name: goal.name, ...draw };
  });
  return { goalWithdrawals, brokerageWithdrawals };
}
