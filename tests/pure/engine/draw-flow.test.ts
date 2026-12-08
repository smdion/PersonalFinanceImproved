/**
 * takeYearDraw and priceYearTax: a sized draw routed, each RMD enforced,
 * followed to each account, then priced, on the engine's own context and
 * state for one invented household: single, 75 in 2026, a $246,000
 * Traditional IRA, 0% return. Its RMD is 246,000 / 24.6 = 10,000.00.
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
import {
  priceYearTax,
  takeYearDraw,
} from "@/lib/pure/engine/projection-year-handlers/draw-flow";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import { engineHousehold } from "../../fixtures/answer-key-household";

function year2026() {
  const input = engineHousehold({
    status: "Single",
    people: [{ birthYear: 1951 }],
    traditionalIra: 246_000,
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
  const drawYear = {
    year: 2026,
    age: setup.age,
    config,
    eligibility: undefined,
    taxRates: input.decumulationDefaults.distributionTaxRates,
    tables: growYearTaxTables(ctx, state, 2026, setup.age),
    ssIncome: 0,
    retirementBasisRatio: undefined,
    setup,
  };
  const need = (targetWithdrawal: number) => ({
    targetWithdrawal,
    taxEstimate: { taxableSS: 0 },
    pay: NO_INCOME_BESIDE,
    ssSurplus: 0,
  });
  return { ctx, state, rmds, drawYear, need };
}

describe("takeYearDraw", () => {
  it("with no RMD to take, the routed draw's totals stand", () => {
    const { ctx, state, drawYear, need } = year2026();
    const taken = takeYearDraw(ctx, state, drawYear, need(4_000), null);
    expect(taken.rmd.totalWithdrawal).toBe(4_000);
    expect(taken.rmd.totalTraditionalWithdrawal).toBe(4_000);
    expect(taken.rmd.rmdAdded).toBe(0);
    expect(taken.rmd.ownerRmd).toBeNull();
  });

  it("an RMD past the target adds Traditional on top, pinned to its owner's IRA", () => {
    const { ctx, state, rmds, drawYear, need } = year2026();
    const taken = takeYearDraw(ctx, state, drawYear, need(4_000), rmds);
    expect(taken.rmd.totalTraditionalWithdrawal).toBe(10_000);
    expect(taken.rmd.rmdAdded).toBe(6_000);
    const ira = ctx.indAccounts.find((ia) => ia.name === "A IRA")!;
    expect(taken.drawn.ledger.indBalance.get(ctx.indKey(ira))).toBe(236_000);
  });
});

describe("priceYearTax", () => {
  // $10,000 of Traditional income at 75, single, is under the 2026
  // standard deduction with the 65+ add-on: no tax.
  it("prices the draw taken, its RMD included", () => {
    const { ctx, state, rmds, drawYear, need } = year2026();
    const taken = takeYearDraw(ctx, state, drawYear, need(4_000), rmds);
    const flow = { ...taken, need: need(4_000) };
    const priced = priceYearTax(ctx, state, drawYear, flow);
    expect(priced.taxFromSlots.totalTraditionalWithdrawal).toBe(10_000);
    expect(priced.cost.taxCost).toBe(0);
  });
});
