/**
 * The year's IRS overflow onto the overflow target's accounts
 * (overflow-credits.ts `creditOverflow`): spec targets in priority order,
 * then the specs with no target, else the joint Retirement brokerages.
 */
import { describe, expect, it } from "vitest";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { creditOverflow } from "@/lib/pure/engine/individual-accounts/overflow-credits";
import {
  makeIndKey,
  specKeyOf,
} from "@/lib/pure/engine/individual-accounts/ledger";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import {
  makeContributionSpec,
  makeIndividualAccount,
  paysInto,
} from "../fixtures/engine-fixtures";

const indKey = makeIndKey();

const brokerage = (
  name: string,
  parentCategory: string,
  ownerPersonId?: number,
): IndividualAccountInput =>
  makeIndividualAccount({
    name,
    category: "brokerage",
    taxType: "afterTax",
    parentCategory,
    ownerPersonId,
    startingBalance: 0,
  });

const joint = brokerage("Joint brokerage", "Retirement");
const owned = brokerage("Owned brokerage", "Retirement", 1);
const portfolio = brokerage("Portfolio brokerage", "Portfolio");
const everyBrokerage = [portfolio, owned, joint];

function run(
  specs: { spec: ContributionSpec; part: IndividualAccountInput }[],
  accounts: IndividualAccountInput[] = everyBrokerage,
) {
  const contributions = new Map<string, number>();
  const overflow = new Map<string, number>();
  creditOverflow(
    {
      indAccounts: accounts,
      indKey,
      indBalance: new Map(accounts.map((a) => [indKey(a), 0])),
      indParentCat: new Map(
        accounts.map((a) => [indKey(a), a.parentCategory!]),
      ),
      overflowToBrokerage: 1000,
      contributionSpecs: specs.map((s) => s.spec),
      specToAccount: new Map(
        specs.map((s) => [specKeyOf(s.spec), [indKey(s.part)]]),
      ),
    },
    contributions,
    overflow,
  );
  return accounts.map((a) => overflow.get(indKey(a)) ?? 0);
}

const specOn = (
  part: IndividualAccountInput,
  contributionAccountId: number,
  targetAnnual?: number,
) => ({
  part,
  spec: makeContributionSpec({
    contributionAccountId,
    account: paysInto(part),
    category: "brokerage",
    taxTreatment: "after_tax",
    targetAnnual,
  }),
});

describe("creditOverflow", () => {
  it("with no brokerage spec, $1,000 goes to the joint Retirement brokerage", () => {
    expect(run([])).toEqual([0, 0, 1000]);
  });

  it("a spec's target is filled first, then the spec with no target takes the rest", () => {
    expect(run([specOn(owned, 1, 300), specOn(joint, 2)])).toEqual([
      0, 300, 700,
    ]);
  });

  it("a Portfolio brokerage's spec takes none of it", () => {
    expect(run([specOn(portfolio, 1)])).toEqual([0, 0, 1000]);
  });

  it("with no Retirement brokerage, throws rather than land in the Portfolio one", () => {
    expect(() => run([], [portfolio])).toThrow(
      "has no account part to land in",
    );
  });
});
