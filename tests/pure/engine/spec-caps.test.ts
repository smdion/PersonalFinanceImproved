/** One year's cap passes on the specs: configured money capped, and the room left after money already in. */
import { describe, expect, it } from "vitest";
import { capAfterHeld, capSpecMoney } from "@/lib/pure/engine/spec-caps";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import { buildCategoryRecord } from "@/lib/config/account-types";
import { acct } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const ira = withAccountId(acct("Alex IRA", "ira", 0, 1));

/** Alex's IRA row, `id` its contribution account. */
const row = (id: number): ContributionSpec => ({
  category: "ira",
  name: "Alex IRA",
  method: "fixed_annual",
  value: 0,
  salaryFraction: 0,
  baseAnnual: 0,
  taxTreatment: "pre_tax",
  personId: 1,
  allocationPriority: 0,
  contributionAccountId: id,
  account: paysInto(ira),
});

/** 2027: a 7,000 IRA limit; Alex is 37, so no catch-up. */
const YEAR = {
  ctx: {
    taxYear: 2027,
    filingStatus: "MFJ",
    limits: { ira_limit: 7_000, ira_catchup_limit: 1_000 },
  },
  people: [{ id: 1, birthYear: 1990 }],
  employerMatch: buildCategoryRecord(() => 0),
  wagesByPerson: null,
};

describe("spec cap passes", () => {
  it("caps a row's configured money at its limit: 9,000 keeps 7,000", () => {
    const { capped } = capSpecMoney([row(1)], [9_000], YEAR);
    expect(capped[0]!.cappedAnnual).toBeCloseTo(7_000, 2);
  });

  it("leaves the room after money already in: 2,000 in, 6,000 wanted, 5,000 fits", () => {
    const specs = [row(1), row(2)];
    const room = capAfterHeld(specs, [2_000, 0], [0, 6_000], YEAR);
    expect(room[1]).toBeCloseTo(5_000, 2);
  });
});
