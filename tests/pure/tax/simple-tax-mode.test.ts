/**
 * Simple mode's setup notes: the notes that describe the household's
 * accounts (marked by `accountNoteAt`) don't apply to the pot, so Simple
 * leaves exactly those out; Standard keeps every note, in order.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import {
  toSimpleTaxMode,
  type SimpleTaxModeParts,
} from "@/lib/pure/tax/simple-tax-mode";
import { acct, household } from "../fixtures/two-person-household";
import { shippedTaxTables } from "../../helpers/tax-data";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types/index";

const zero = { "401k": 0, "403b": 0, hsa: 0, ira: 0, brokerage: 0 };
const parts: SimpleTaxModeParts = {
  retirementBuckets: {
    preTax: 500000,
    taxFree: 0,
    hsa: 0,
    afterTax: 0,
    afterTaxBasis: 0,
  },
  defaults: {
    baseYearContributions: zero,
    baseYearEmployerMatch: zero,
    employerMatchRateByCategory: zero,
    accountSplits: { ...zero, "401k": 1 },
    taxSplits: {},
  },
};

const NOTES = [
  "setup A",
  "unlinked rows",
  "setup B",
  "unlinked contributions",
  "setup C",
];

function withNotes() {
  return {
    ...household([acct("Ann 401k", "401k", 500000, 1)]),
    inputWarnings: NOTES,
    accountNoteAt: [1, 3],
  };
}

/** The input's notes as a run shows them: its warnings, in their order. */
const shown = (warnings: string[]) => warnings.filter((w) => NOTES.includes(w));

describe("Simple mode's setup notes", () => {
  it("leaves out exactly the notes that describe the accounts, keeping the rest in order", () => {
    const simple = toSimpleTaxMode(withNotes(), parts);
    expect(simple.inputWarnings).toEqual(["setup A", "setup B", "setup C"]);
    expect(simple.accountNoteAt).toBeUndefined();
    expect(shown(calculateProjection(simple).warnings)).toEqual([
      "setup A",
      "setup B",
      "setup C",
    ]);
  });

  it("leaves Standard's notes as they are, every one in its place", () => {
    expect(shown(calculateProjection(withNotes()).warnings)).toEqual(NOTES);
  });

  it("keeps every note when none describes the accounts", () => {
    const { accountNoteAt: _at, ...input } = withNotes();
    expect(toSimpleTaxMode(input, parts).inputWarnings).toEqual(NOTES);
  });
});

describe("Simple mode and each year's own tax year", () => {
  const brackets = (scale: number) =>
    [
      { threshold: 0, baseWithholding: 0, rate: 0.1 },
      { threshold: 20000, baseWithholding: 2000, rate: 0.22 },
      { threshold: 80000, baseWithholding: 15200, rate: 0.32 },
    ].map((b) => ({
      ...b,
      threshold: b.threshold * scale,
      baseWithholding: b.baseWithholding * scale,
    }));
  // The newest stored year is 2027; the 2026 year has half its brackets
  // and a smaller deduction, read by the plan's 2026 row only.
  const tables = (earlier: boolean) => ({
    distributionTaxRates: {
      ...household([]).decumulationDefaults.distributionTaxRates,
      taxBrackets: brackets(1),
      standardDeduction: 30000,
      taxDataYear: 2027,
      ...(earlier && {
        earlierTaxYears: [
          {
            ...shippedTaxTables(2026),
            taxBrackets: brackets(0.5),
            standardDeduction: 10000,
            taxDataYear: 2026,
          },
        ],
      }),
    },
  });
  const run = (earlier: boolean, simple: boolean) => {
    const input = household(
      [acct("Ann 401k", "401k", 500000, 1)],
      {},
      tables(earlier),
    );
    // Every year is retired (Ann 78, Bo 65).
    return calculateProjection(
      simple ? toSimpleTaxMode(input, parts) : input,
    ).projectionByYear.filter(
      (y): y is EngineDecumulationYear => y.phase === "decumulation",
    );
  };

  it("the household's own projection reads the 2026 tables in 2026", () => {
    expect(run(true, false)[0]!.taxCost).not.toBe(
      run(false, false)[0]!.taxCost,
    );
  });

  it("Simple's pot is taxed by no table: an earlier tax year moves no money", () => {
    const withoutDeduction = (rows: ReturnType<typeof run>) =>
      rows.map((row) => ({ ...row, standardDeduction: null }));
    const [earlier, newest] = [run(true, true), run(false, true)];
    expect(withoutDeduction(earlier)).toEqual(withoutDeduction(newest));
    // The row still reports its own year's deduction, as the Advanced one does.
    expect(earlier[0]!.standardDeduction).toBe(10000);
  });
});
