/**
 * The employer match lands by parent (Step 3 of distributeContributions):
 * each parent the match names takes its share on its own parts, a match
 * naming none is Retirement money, and a part with no stored parent is
 * Retirement's (`moneyParent`).
 */
import { describe, expect, it } from "vitest";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import { distributeContributions } from "@/lib/pure/engine/individual-accounts/contributions";
import {
  makeAccumulationSlot,
  makeIndividualAccount,
  retirementOverflow,
} from "../fixtures/engine-fixtures";

const part = (name: string, parentCategory?: string) =>
  makeIndividualAccount({
    name,
    category: "401k",
    taxType: "preTax",
    startingBalance: 1000,
    ...(parentCategory ? { parentCategory } : {}),
  });

function matchOf(
  parts: IndividualAccountInput[],
  byParent?: [string, number][],
): (number | undefined)[] {
  const { indMatch } = distributeContributions({
    slots: [makeAccumulationSlot("401k", { employerMatch: 100 })],
    contributionSpecs: [],
    keptShares: [],
    indAccounts: parts,
    indKey: accountIdKeyOf,
    indBalance: new Map(parts.map((p) => [accountIdKeyOf(p), 1000])),
    indParentCat: new Map(
      parts.flatMap((p) =>
        p.parentCategory ? [[accountIdKeyOf(p), p.parentCategory]] : [],
      ),
    ),
    specToAccount: new Map(),
    accountsWithSpecs: new Set(),
    projectedSalary: 100000,
    currentSalary: 100000,
    limitGrowthRate: 0,
    yearIndex: 1,
    proRate: 1,
    useRealContributions: false,
    overflow: retirementOverflow(0),
    rampAmount: 0,
    ...(byParent
      ? { employerMatchByParentCat: new Map([["401k", new Map(byParent)]]) }
      : {}),
  });
  return parts.map((p) => indMatch.get(accountIdKeyOf(p)));
}

describe("the employer match by parent", () => {
  it("a match naming Retirement lands on a part with no stored parent, which is Retirement's", () => {
    expect(
      matchOf(
        [part("No parent"), part("Portfolio", "Portfolio")],
        [["Retirement", 4000]],
      ),
    ).toEqual([100, undefined]);
  });

  it("a match naming both parents splits by what each names, on its own parts", () => {
    expect(
      matchOf(
        [part("Retirement", "Retirement"), part("Portfolio", "Portfolio")],
        [
          ["Retirement", 3000],
          ["Portfolio", 1000],
        ],
      ),
    ).toEqual([75, 25]);
  });

  it("a match naming no parent lands on the Retirement parts only", () => {
    expect(
      matchOf([
        part("Retirement", "Retirement"),
        part("Portfolio", "Portfolio"),
      ]),
    ).toEqual([100, undefined]);
  });
});
