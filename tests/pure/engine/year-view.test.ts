import { describe, it, expect } from "vitest";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { buildIndividualYearBalances } from "@/lib/pure/engine/individual-accounts/reconcile";
import { yearAccountView } from "@/lib/pure/engine/individual-accounts/year-view";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";
import { acct, household } from "../fixtures/two-person-household";
import { calculateProjection } from "@/lib/pure/engine";

const indKey = makeIndKey();

/** One part of each kind the view tells apart, in a decumulation year. */
function yearOf(balances: number[], draws: number[]) {
  const parts: IndividualAccountInput[] = [
    makeIndividualAccount({ name: "Held 401k", category: "401k" }),
    {
      ...makeIndividualAccount({ name: "Synthetic IRA", category: "ira" }),
      origin: "synthetic",
    },
    {
      ...makeIndividualAccount({
        name: "Projected brokerage",
        category: "brokerage",
        taxType: "afterTax",
      }),
      origin: "projected",
    },
  ];
  const keys = parts.map((p) => indKey(p));
  const records = buildIndividualYearBalances(
    parts,
    indKey,
    new Map(keys.map((k, i) => [k, balances[i]!])),
    new Map(keys.map((k) => [k, "Retirement"])),
    "decumulation",
    { withdrawal: new Map(keys.map((k, i) => [k, draws[i]!])) },
  );
  return { parts, records };
}

describe("yearAccountView", () => {
  it("builds a record for every part, in parts order", () => {
    const { records } = yearOf([0, 5000, 0], [0, 0, 0]);
    expect(records.map((r) => r.name)).toEqual([
      "Held 401k",
      "Synthetic IRA",
      "Projected brokerage",
    ]);
  });

  it("lists a held part even when empty, never a synthetic one, and no projected one while it holds nothing", () => {
    const { parts, records } = yearOf([0, 5000, 0], [0, 0, 0]);
    const view = yearAccountView(parts, records, true);
    expect(view.individualAccountBalances.map((r) => r.name)).toEqual([
      "Held 401k",
    ]);
  });

  it("lists a projected part once it holds money", () => {
    const { parts, records } = yearOf([0, 5000, 1200], [0, 0, 0]);
    const view = yearAccountView(parts, records, true);
    expect(view.individualAccountBalances.map((r) => r.name)).toEqual([
      "Held 401k",
      "Projected brokerage",
    ]);
  });

  it("lists a projected part that only drew this year", () => {
    const { parts, records } = yearOf([0, 0, 0], [0, 0, 300]);
    const view = yearAccountView(parts, records, true);
    expect(view.individualAccountBalances.map((r) => r.name)).toEqual([
      "Held 401k",
      "Projected brokerage",
    ]);
  });

  it("lists no rows on a run with no entered account", () => {
    const { parts, records } = yearOf([4000, 5000, 1200], [0, 0, 300]);
    expect(
      yearAccountView(parts, records, false).individualAccountBalances,
    ).toEqual([]);
  });
});

describe("a held run's slice totals", () => {
  it("equal, per field and year, the sum of the rows listed in each slice", () => {
    const parent = (ia: IndividualAccountInput, parentCategory: string) => ({
      ...ia,
      parentCategory,
    });
    const result = calculateProjection(
      household([
        parent(acct("Ann 401k", "401k", 300000, 1), "Retirement"),
        parent(acct("Bo 401k", "401k", 120000, 2), "Retirement"),
        parent(acct("Ann Roth IRA", "ira", 80000, 1, "taxFree"), "Retirement"),
        parent(
          acct("Joint taxable", "brokerage", 90000, 1, "afterTax"),
          "Portfolio",
        ),
        parent(
          acct("Bo taxable", "brokerage", 40000, 2, "afterTax"),
          "Portfolio",
        ),
      ]),
    );
    expect(result.holdsRealAccount).toBe(true);
    const cents = (v: number | undefined) =>
      v === undefined ? undefined : Math.round(v * 100);
    for (const y of result.projectionByYear) {
      expect(y.individualAccountBalances.length).toBeGreaterThan(0);
      const fromRows = new Map<string, Record<string, number | undefined>>();
      for (const row of y.individualAccountBalances) {
        const key = `${row.parentCategory}/${row.category}/${row.taxType}`;
        const sum = fromRows.get(key) ?? {
          balance: 0,
          contribution: 0,
          employerMatch: 0,
          growth: 0,
          withdrawal: 0,
        };
        sum.balance! += row.balance;
        sum.contribution! += row.contribution;
        sum.employerMatch! += row.employerMatch;
        sum.growth! += row.growth;
        sum.withdrawal! += row.draw ? row.draw.withdrawal : 0;
        if (row.costBasis !== undefined)
          sum.costBasis = (sum.costBasis ?? 0) + row.costBasis;
        fromRows.set(key, sum);
      }
      const fromSlices = new Map(
        y.sliceTotals.map((s) => [
          `${s.parentCategory}/${s.category}/${s.taxType}`,
          s,
        ]),
      );
      expect([...fromSlices.keys()], String(y.year)).toEqual([
        ...fromRows.keys(),
      ]);
      for (const [key, sum] of fromRows) {
        const slice = fromSlices.get(key)!;
        for (const field of Object.keys(sum) as (keyof typeof slice)[])
          expect(
            cents(slice[field] as number),
            `${y.year} ${key} ${field}`,
          ).toBe(cents(sum[field]));
      }
    }
  });
});

describe("yearAccountView's slice totals", () => {
  it("sums the listed and the synthetic parts by parent, account type and tax type", () => {
    const { parts, records } = yearOf([4000, 5000, 1200], [100, 200, 300]);
    expect(yearAccountView(parts, records, true).sliceTotals).toEqual([
      {
        parentCategory: "Retirement",
        category: "401k",
        taxType: "preTax",
        balance: 4000,
        contribution: 0,
        employerMatch: 0,
        growth: 0,
        withdrawal: 100,
      },
      {
        parentCategory: "Retirement",
        category: "ira",
        taxType: "preTax",
        balance: 5000,
        contribution: 0,
        employerMatch: 0,
        growth: 0,
        withdrawal: 200,
      },
      {
        parentCategory: "Retirement",
        category: "brokerage",
        taxType: "afterTax",
        balance: 1200,
        contribution: 0,
        employerMatch: 0,
        growth: 0,
        withdrawal: 300,
      },
    ]);
  });

  it("states the slices on a run with no entered account too", () => {
    const { parts, records } = yearOf([4000, 5000, 1200], [0, 0, 0]);
    const listed = yearAccountView(parts, records, true).sliceTotals;
    expect(yearAccountView(parts, records, false).sliceTotals).toEqual(listed);
  });

  it("leaves out a projected part that holds nothing", () => {
    const { parts, records } = yearOf([4000, 5000, 0], [0, 0, 0]);
    const slices = yearAccountView(parts, records, true).sliceTotals;
    expect(slices.map((s) => s.category)).toEqual(["401k", "ira"]);
  });

  it("adds two parts of one slice, with their basis and the overflow fields", () => {
    const parts: IndividualAccountInput[] = [
      makeIndividualAccount({
        name: "Brokerage A",
        category: "brokerage",
        taxType: "afterTax",
      }),
      makeIndividualAccount({
        name: "Brokerage B",
        category: "brokerage",
        taxType: "afterTax",
      }),
    ];
    const [a, b] = parts.map((p) => indKey(p));
    const records = buildIndividualYearBalances(
      parts,
      indKey,
      new Map([
        [a!, 1000.25],
        [b!, 2000.5],
      ]),
      new Map([
        [a!, "Portfolio"],
        [b!, "Portfolio"],
      ]),
      "accumulation",
      {
        contribs: new Map([
          [a!, 300],
          [b!, 700],
        ]),
        match: new Map([[a!, 50]]),
        growth: new Map([
          [a!, 10],
          [b!, 20],
        ]),
        intentional: new Map([[a!, 300]]),
        overflow: new Map([[b!, 600]]),
        ramp: new Map([[b!, 100]]),
        brokerageBasis: new Map([
          [a!, 900],
          [b!, 1800],
        ]),
      },
    );
    expect(yearAccountView(parts, records, true).sliceTotals).toEqual([
      {
        parentCategory: "Portfolio",
        category: "brokerage",
        taxType: "afterTax",
        balance: 3000.75,
        contribution: 1000,
        employerMatch: 50,
        growth: 30,
        withdrawal: 0,
        costBasis: 2700,
        intentionalContribution: 300,
        overflowContribution: 600,
        rampContribution: 100,
      },
    ]);
  });
});
