/** RMD Spending's owners: each person's share of the retirement balance by what
 *  their Retirement parts hold; a joint, ownerless or unknown owner's part
 *  counts toward the older owner; Portfolio parts never count. */
import { describe, expect, it } from "vitest";
import { rmdOwnersOf } from "@/lib/pure/engine/projection-year-handlers/rmd-owners";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";

const indKey = makeIndKey();
const part = (name: string, owner: number | undefined, parent: string) =>
  makeIndividualAccount({
    name,
    category: "ira",
    parentCategory: parent,
    ownerPersonId: owner,
  });
// Alex (1) born 1960, RMD age 75; Sam (2) born 1956, RMD age 73.
const rmdStartAgeByPerson = new Map([
  [1, { startAge: 75, birthYear: 1960 }],
  [2, { startAge: 73, birthYear: 1956 }],
]);

function owners(
  parts: ReturnType<typeof part>[],
  balances: number[],
  retirementBalance: number,
) {
  const indBalance = new Map(parts.map((p, i) => [indKey(p), balances[i]!]));
  const build = rmdOwnersOf(
    { indAccounts: parts, indKey, rmdStartAgeByPerson },
    indBalance,
    2030,
    retirementBalance,
  );
  return build();
}

describe("rmdOwnersOf", () => {
  it("splits the retirement balance by each owner's Retirement parts", () => {
    const got = owners(
      [
        part("Alex IRA", 1, "Retirement"),
        part("Sam IRA", 2, "Retirement"),
        part("Sam Portfolio IRA", 2, "Portfolio"),
      ],
      [300_000, 100_000, 999_000],
      400_000,
    );
    expect(got).toEqual([
      { balance: 300_000, age: 70, startAge: 75 },
      { balance: 100_000, age: 74, startAge: 73 },
    ]);
  });

  it("an ownerless or unknown owner's part counts toward the older owner", () => {
    const got = owners(
      [
        part("Alex IRA", 1, "Retirement"),
        part("Joint IRA", undefined, "Retirement"),
        part("Gone owner IRA", 9, "Retirement"),
      ],
      [100_000, 200_000, 100_000],
      400_000,
    );
    expect(got).toEqual([
      { balance: 100_000, age: 70, startAge: 75 },
      { balance: 300_000, age: 74, startAge: 73 },
    ]);
  });

  it("one owner holds the whole retirement balance, to the cent", () => {
    const got = owners(
      [part("Alex IRA", 1, "Retirement"), part("Alex Roth", 1, "Retirement")],
      [123_456.78, 0.01],
      123_456.79,
    );
    expect(got).toEqual([{ balance: 123_456.79, age: 70, startAge: 75 }]);
  });

  it("no Retirement part held: every person, with nothing", () => {
    const got = owners([part("Sam Portfolio IRA", 2, "Portfolio")], [5_000], 0);
    expect(got).toEqual([
      { balance: 0, age: 70, startAge: 75 },
      { balance: 0, age: 74, startAge: 73 },
    ]);
  });

  it("a part with no balance entry throws, naming it", () => {
    const alex = part("Alex IRA", 1, "Retirement");
    const build = rmdOwnersOf(
      { indAccounts: [alex], indKey, rmdStartAgeByPerson },
      new Map(),
      2030,
      0,
    );
    expect(() => build()).toThrow("Alex IRA");
  });
});
