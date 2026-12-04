/** A check past an account's covered paydays takes nothing from a row in an IRS limit group, and
 *  that row's FICA-exempt money goes back into FICA wages (checkMoneyFor). */
import { describe, expect, it } from "vitest";
import { account, job } from "../fixtures/paycheck-answer-key";
import { checkMoneyFor } from "@/lib/pure/paycheck/extra-check";
import type { ContributionAccountInput } from "@/lib/pure/paycheck/paycheck.types";

const usual = {
  preTax: 1_000,
  postTax: 0,
  ficaBase: 5_000,
  federalTaxableGross: 4_000,
  federalWithholding: 500,
};
const k401 = (coveredChecks = 26): ContributionAccountInput => ({
  ...account({
    name: "401k",
    perCheck: 1_000,
    checks: 26,
    treatment: "pre_tax",
  }),
  extraCheck: { coveredChecks, takesNothing: true },
});
const moneyFor = (accounts: ContributionAccountInput[]) =>
  checkMoneyFor(job({ salary: 130_000, period: "biweekly", accounts }), usual);

describe("checkMoneyFor", () => {
  it("a covered payday is the usual check", () => {
    expect(moneyFor([k401()])(26)).toBe(usual);
  });

  it("past the covered paydays: an IRS-limited row's whole amount is cut", () => {
    const check = moneyFor([k401()])(27);
    expect(check.cut).toEqual({ preTax: 1_000, postTax: 0, ficaExempt: 0 });
    expect(check.preTax).toBe(0);
    expect(check.federalTaxableGross).toBe(5_000);
    expect(check.federalWithholding).toBeGreaterThan(usual.federalWithholding);
  });

  it("every payday past the covered ones is cut", () => {
    const money = moneyFor([k401(25)]);
    expect(money(25).cut).toBeUndefined();
    expect(money(26).cut?.preTax).toBe(1_000);
    expect(money(27).cut?.preTax).toBe(1_000);
  });

  it("a row in no limit group takes its usual amount", () => {
    const brokerage = {
      ...k401(),
      extraCheck: { coveredChecks: 26, takesNothing: false },
    };
    expect(moneyFor([brokerage])(27)).toBe(usual);
  });

  it("an HSA past the covered paydays: no money, and its exempt part is FICA wages again", () => {
    // HSA 200 a check, exempt cap 5,200 = 26 × 200: 200 exempt on a usual check.
    const hsa: ContributionAccountInput = {
      ...account({
        name: "HSA",
        perCheck: 200,
        checks: 26,
        treatment: "hsa",
        ficaExemptAnnualCap: 5_200,
      }),
      extraCheck: { coveredChecks: 26, takesNothing: true },
    };
    const check = moneyFor([hsa])(27);
    expect(check.cut).toEqual({ preTax: 200, postTax: 0, ficaExempt: 200 });
    expect(check.ficaBase).toBe(5_200);
  });
});
