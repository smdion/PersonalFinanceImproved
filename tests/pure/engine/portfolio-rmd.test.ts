/**
 * withPortfolioRmd: the Portfolio-parented Traditional parts pay their
 * share of their owner's RMD beside the year's draw, on the engine's own
 * context and state for one invented household (ret/RR10-P1's): single,
 * 75 in 2026, a $246,000 Retirement IRA and a $123,000 Traditional IRA
 * held as Portfolio money, 0% return.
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
import { withPortfolioRmd } from "@/lib/pure/engine/projection-year-handlers/portfolio-rmd";
import { engineHousehold } from "../../fixtures/answer-key-household";

describe("withPortfolioRmd", () => {
  // RMD 369,000 / 24.6 = 15,000.00; the Portfolio IRA's share is
  // 123,000 / 24.6 = 5,000.00, untaxed at 75 on $15,000 of income.
  it("adds the Portfolio share to the pay beside the draw, keeping its other income", () => {
    const input = engineHousehold({
      status: "Single",
      people: [{ birthYear: 1951 }],
      traditionalIra: 246_000,
      portfolioTraditionalIra: 123_000,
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
    const pay = { wages: 1_000, portfolioRmd: 0, taxAlone: 0 };
    const priced = {
      taxRates: input.decumulationDefaults.distributionTaxRates,
      tables: growYearTaxTables(ctx, state, 2026, setup.age),
      ssIncome: 0,
      pay,
    };
    expect(withPortfolioRmd(ctx, state, priced, rmds)).toEqual({
      wages: 1_000,
      portfolioRmd: 5_000,
      taxAlone: 0,
    });
  });
});
