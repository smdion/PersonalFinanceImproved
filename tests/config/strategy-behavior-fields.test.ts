/**
 * Proof for the strategy behavior fields: each answers as the string checks
 * it replaced (`=== "guyton_klinger"`, `=== "spending_decline"`) for every
 * configured strategy and for stored keys that name none; `spendingRule`
 * answers as the flags it replaced.
 */
import { describe, it, expect } from "vitest";
import {
  WITHDRAWAL_STRATEGY_VALUES,
  getStrategyMeta,
  seedsFromBudget,
  type WithdrawalStrategyType,
} from "@/lib/config/withdrawal-strategies";
import {
  gkAnchorRate,
  strategyAnchorRate,
} from "@/lib/pure/retirement/gk-anchor-rate";

/** Stored keys no configured strategy matches. */
const UNKNOWN = ["", "guardrails", "GUYTON_KLINGER", "toString", "constructor"];
const KEYS = [...WITHDRAWAL_STRATEGY_VALUES, ...UNKNOWN];

/** One accumulation year then two retirement years: an anchor rate of 4%. */
const YEARS = [
  { phase: "accumulation" as const, retirementBalance: 1_000_000 },
  {
    phase: "decumulation" as const,
    retirementBalance: 980_000,
    projectedExpenses: 60_000,
    ssIncome: 20_000,
  },
  {
    phase: "decumulation" as const,
    retirementBalance: 960_000,
    projectedExpenses: 61_000,
    ssIncome: 20_500,
  },
];

/** The flags `spendingRule` replaced, as each strategy set them: income source, used the
 *  withdrawal rate, used the raise, tracked an anchor rate, started its rule at the RMD age. */
const OLD_FLAGS: Record<
  WithdrawalStrategyType,
  [string, boolean, boolean, boolean, boolean]
> = {
  fixed: ["budget", true, true, false, false],
  forgo_inflation_after_loss: ["budget", true, true, false, false],
  rmd_spending: ["formula", false, false, false, true],
  guyton_klinger: ["rate", true, true, true, false],
  spending_decline: ["budget", true, false, false, false],
  constant_percentage: ["rate", false, false, false, false],
  endowment: ["rate", false, false, false, false],
  vanguard_dynamic: ["rate", false, false, false, false],
  vpw: ["formula", false, false, false, false],
};

describe("strategy behavior fields match the checks they replaced", () => {
  it("the fixture has an anchor rate", () => {
    expect(gkAnchorRate(YEARS)).toBeCloseTo(0.04, 10);
  });

  it.each(KEYS)("strategyAnchorRate(%j)", (key) => {
    expect(strategyAnchorRate(key, YEARS)).toBe(
      key === "guyton_klinger" ? gkAnchorRate(YEARS) : null,
    );
  });

  it("strategyAnchorRate(undefined)", () => {
    expect(strategyAnchorRate(undefined, YEARS)).toBeNull();
  });

  it.each(WITHDRAWAL_STRATEGY_VALUES)("spendingRule flags for %j", (key) => {
    const rule = getStrategyMeta(key).spendingRule;
    const incomeSource =
      rule.yearOne === "formula" || rule.yearOne === "budget"
        ? rule.yearOne
        : "rate";
    expect([
      incomeSource,
      seedsFromBudget(rule),
      rule.laterYears === "raise",
      rule.yearOne === "budget_anchor",
      rule.budgetUntil === "rmd_age",
    ]).toEqual(OLD_FLAGS[key]);
  });
});
