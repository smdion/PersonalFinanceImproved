/**
 * yearIncomeBesideDraw: a retirement year's income beside its draw, at the
 * year's start, on the engine's own context and state for one invented
 * household (ret/RR10-P1's): single, 75 in 2026, a $246,000 Retirement IRA
 * and a $123,000 Traditional IRA held as Portfolio money, 0% return.
 */
import { describe, expect, it } from "vitest";
import { validateEngineInputs } from "@/lib/pure/engine/input-validation";
import { resolveLumpSums } from "@/lib/pure/engine/lump-sum-targets";
import { resolveDecumulationConfig } from "@/lib/pure/engine/override-resolution";
import { buildProjectionContext } from "@/lib/pure/engine/projection-year-handlers/context";
import { buildProjectionState } from "@/lib/pure/engine/projection-year-handlers/state";
import { runPreYearSetup } from "@/lib/pure/engine/projection-year-handlers/pre-year-setup";
import { yearRmdAndQcd } from "@/lib/pure/engine/projection-year-handlers/year-rmd-qcd";
import { growYearTaxTables } from "@/lib/pure/engine/projection-year-handlers/year-tax-tables";
import { yearIncomeBesideDraw } from "@/lib/pure/engine/projection-year-handlers/year-start";
import { engineHousehold } from "../../fixtures/answer-key-household";

function yearStart(portfolioTraditionalIra: number) {
  const input = engineHousehold({
    status: "Single",
    people: [{ birthYear: 1951 }],
    traditionalIra: 246_000,
    portfolioTraditionalIra,
    spending: 10_000,
    endYear: 2032,
  });
  const ctx = {
    ...buildProjectionContext(input, validateEngineInputs(input, [])),
    lumpSumTargets: resolveLumpSums(input).targets,
    lumpSumsByYear: resolveLumpSums(input).byYear,
  };
  const state = buildProjectionState(input, ctx);
  const setup = runPreYearSetup(ctx, state, 0);
  if (setup.isAccumulation) throw new Error("2026 is a retirement year");
  const config = resolveDecumulationConfig(
    2026,
    input.decumulationDefaults,
    ctx.sortedDecumulationOverrides,
  );
  const rmds = yearRmdAndQcd(ctx, state, setup, config);
  const start = {
    setup,
    saving: { slots: [] },
    taxRates: input.decumulationDefaults.distributionTaxRates,
    tables: growYearTaxTables(ctx, state, 2026, setup.age),
    ssIncome: 0,
  };
  const result = yearIncomeBesideDraw(ctx, state, start, rmds);
  const balanceOf = (pick: (name: string, parent?: string) => boolean) =>
    ctx.indAccounts
      .filter((ia) => pick(ia.name, ia.parentCategory))
      .reduce((s, ia) => s + (state.indBalance.get(ctx.indKey(ia)) ?? 0), 0);
  return { result, balanceOf };
}

describe("yearIncomeBesideDraw", () => {
  // RMD 369,000 / 24.6 = 15,000.00; the Portfolio IRA's share is
  // 123,000 / 24.6 = 5,000.00. $15,000 of income owes no tax at 75, so all
  // 5,000.00 lands in the projected Portfolio brokerage.
  it("takes the Portfolio parts' RMD share as income beside the draw, its net to a Portfolio brokerage", () => {
    const { result, balanceOf } = yearStart(123_000);
    expect(result.pay.portfolioRmd).toBe(5_000);
    expect(result.pay.taxAlone).toBe(0);
    expect(balanceOf((name) => name === "A Portfolio IRA")).toBe(118_000);
    expect(
      balanceOf(
        (name, parent) => name.includes("Brokerage") && parent === "Portfolio",
      ),
    ).toBe(5_000);
    // The year's setup reads the balances after it.
    expect(result.setup.nonRetirement.trad.ira).toBe(118_000);
  });

  it("with no Portfolio Traditional part, the income beside the draw is the work months' alone", () => {
    const { result } = yearStart(0);
    expect(result.pay.portfolioRmd).toBe(0);
    expect(result.pay.wages).toBe(0);
    expect(result.pay.taxAlone).toBe(0);
  });
});
