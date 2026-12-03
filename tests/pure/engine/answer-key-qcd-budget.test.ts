/**
 * Answer key, a QCD and the year's spending need (RET-09, decision D12.1).
 * Worked by hand from the rules first, never read from `src/`. Invented
 * household only.
 *
 * Citations: IRC 408(d)(8) (a QCD is excluded from gross income, up to the
 * per-person limit: 111,000 for 2026, Notice 2025-67); Pub 590-B (2025)
 * "Qualified charitable distributions" (a QCD counts toward the RMD);
 * Treas. Reg. § 1.401(a)(9)-5(a)(1), Pub 590-B (2025) Table III (Uniform
 * Lifetime: 75 → 24.6). Ledgr has no giving line in the Retirement budget,
 * so the whole QCD sits on top (docs/CALCULATIONS.md RET-09): it is a
 * gift, never living costs, and the spending is drawn in full beside it.
 */
import { describe, it } from "vitest";
import { cents, runOneYear } from "../../fixtures/answer-key";
import { engineHouseholdFixture } from "../../fixtures/answer-key-household";
import { engineInput } from "../fixtures/engine-input";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types";

// Single, born 1951 (January), retired: 75 in 2026, past 70½. A
// $1,000,000 Traditional IRA, 0% return, spending $15,000, no Social
// Security, Maximize QCD on.
// RMD: 1,000,000 / 24.6 = 40,650.41.
// QCD: min(111,000 limit, 1,000,000 IRA) = 111,000. It meets the whole
// RMD, so no taxable RMD is left to take.
// Spending: the QCD is on top, so the $15,000 is drawn from the IRA as
// well. It is the only taxable income, below the $16,100 standard
// deduction: no tax, so the draw is 15,000.00.
// The IRA ends 1,000,000 − 111,000 − 15,000 = 874,000.00.
function qcdYear(): EngineDecumulationYear {
  const fixture = engineHouseholdFixture({
    status: "Single",
    people: [{ birthYear: 1951 }],
    traditionalIra: 1_000_000,
    spending: 15_000,
    endYear: 2027,
  });
  fixture.decumulationDefaults.qcdMaximize = true;
  const row = runOneYear(engineInput(fixture), 2026);
  if (row.phase !== "decumulation") throw new Error("2026 is not retired");
  return row;
}

describe("answer key: a QCD sits on top of the spending need", () => {
  it("ret/QCD-B1 [RET-09] the QCD meets the RMD; the year's spending is still drawn in full", () => {
    const row = qcdYear();
    const ira = row.individualAccountBalances.find((a) => a.name === "A IRA");
    cents(
      {
        rmd: row.rmdAmount,
        qcd: row.qcdAmount,
        draw: row.totalWithdrawal,
        tax: row.taxCost,
        excess: row.rmdExcessAmount,
        shortfall: row.rmdShortfallAmount,
        ira: ira?.balance ?? Number.NaN,
      },
      {
        rmd: 40_650.41,
        qcd: 111_000,
        draw: 15_000,
        tax: 0,
        excess: 0,
        shortfall: 0,
        ira: 874_000,
      },
      1,
    );
  });
});
