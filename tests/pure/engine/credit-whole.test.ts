/** Money placed over account parts (part-weights.ts `creditWhole`): an
 *  amount of half a cent or more with no part to land in throws. */
import { describe, expect, it } from "vitest";
import { creditWhole } from "@/lib/pure/engine/individual-accounts/part-weights";
import { unclaimedSlot } from "@/lib/pure/engine/individual-accounts/own-part-credits";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import {
  makeAccumulationSlot,
  makeIndividualAccount,
} from "../fixtures/engine-fixtures";

describe("creditWhole", () => {
  it("throws when money has no part to land in", () => {
    expect(() => creditWhole([], 0.005, [], [new Map()])).toThrow(
      "has no account part to land in",
    );
  });

  it("places dust under half a cent nowhere, without throwing", () => {
    const into = new Map<string, number>();
    creditWhole([], 0.004, [], [into]);
    expect(into.size).toBe(0);
  });

  it("places the whole amount over its parts", () => {
    const into = new Map<string, number>();
    creditWhole(["a", "b"], 1, [0.5, 0.5], [into]);
    expect([...into.values()].reduce((s, x) => s + x, 0)).toBeCloseTo(1, 10);
  });

  it("a slot's unclaimed money with only Portfolio parts of its slice throws, never lost", () => {
    const portfolio401k = makeIndividualAccount({
      name: "Portfolio 401k",
      category: "401k",
      taxType: "preTax",
      parentCategory: "Portfolio",
    });
    const ledger = {
      indAccounts: [portfolio401k],
      indKey: accountIdKeyOf,
      indBalance: new Map([[accountIdKeyOf(portfolio401k), 100000]]),
      indParentCat: new Map([[accountIdKeyOf(portfolio401k), "Portfolio"]]),
      overflowToBrokerage: 0,
    };
    const slot = makeAccumulationSlot("401k", {
      employeeContrib: 100,
      traditionalContrib: 100,
      rothContrib: 0,
    });
    expect(() => unclaimedSlot(ledger, slot, new Map())).toThrow(
      "has no account part to land in",
    );
  });
});
