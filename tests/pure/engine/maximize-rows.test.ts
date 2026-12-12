/** Auto Maximize rows: each takes its share of its person's room in its limit group. */
import { describe, expect, it } from "vitest";
import {
  maximizedMoney,
  withStoredAmounts,
} from "@/lib/pure/engine/maximize-rows";
import { fundGapYearSaving } from "@/lib/pure/engine/projection-year-handlers/gap-year-saving";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import type { AccumulationSlot } from "@/lib/pure/engine/types/routing";
import { buildCategoryRecord } from "@/lib/config/account-types";
import { acct } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const ira = withAccountId(acct("Alex IRA", "ira", 0, 1));

/** Alex's IRA row of `dollars`, with Auto Maximize on at `part` unless `over` says. */
const row = (
  id: number,
  dollars: number,
  over: Partial<ContributionSpec> = {},
): ContributionSpec => ({
  category: "ira",
  name: "Alex IRA",
  method: "fixed_annual",
  value: dollars,
  salaryFraction: 0,
  baseAnnual: dollars,
  taxTreatment: "pre_tax",
  personId: 1,
  allocationPriority: 0,
  contributionAccountId: id,
  account: paysInto(ira),
  maximize: { weight: dollars, part: 1 },
  ...over,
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

describe("maximizedMoney", () => {
  it("leaves the money as it is with no maximize row", () => {
    const money = [3_000];
    expect(
      maximizedMoney([row(1, 3_000, { maximize: undefined })], money, YEAR),
    ).toBe(money);
  });

  it("gives a maximize row the room: 7,000", () => {
    const [money] = maximizedMoney([row(1, 3_000)], [3_000], YEAR);
    expect(money).toBeCloseTo(7_000, 2);
  });

  it("splits the room by weight: 3,000 and 1,000 take 5,250 and 1,750", () => {
    const money = maximizedMoney(
      [row(1, 3_000), row(2, 1_000)],
      [3_000, 1_000],
      YEAR,
    );
    expect(money[0]).toBeCloseTo(5_250, 2);
    expect(money[1]).toBeCloseTo(1_750, 2);
  });

  it("splits the room equally when no row had money: 3,500 each", () => {
    const money = maximizedMoney([row(1, 0), row(2, 0)], [0, 0], YEAR);
    expect(money[0]).toBeCloseTo(3_500, 2);
    expect(money[1]).toBeCloseTo(3_500, 2);
  });

  it("takes its part of the room: half of 7,000 is 3,500", () => {
    const half = row(1, 3_000, { maximize: { weight: 3_000, part: 0.5 } });
    expect(maximizedMoney([half], [3_000], YEAR)[0]).toBeCloseTo(3_500, 2);
  });

  it("keeps a row's money when its type has no IRS limit", () => {
    const brokerage = row(1, 3_000, { category: "brokerage" });
    expect(maximizedMoney([brokerage], [3_000], YEAR)[0]).toBe(3_000);
  });

  // A family HSA limit is one room for both spouses plus each one's own catch-up:
  // 8,550 + 1,000 + 1,000 = 10,550, split equally: 5,275 each.
  it("gives a family HSA both spouses' catch-ups: 5,275 each of 10,550", () => {
    const hsa = (personId: number) =>
      row(personId, 1_000, {
        category: "hsa",
        taxTreatment: "hsa",
        hsaCoverageType: "family",
        personId,
      });
    const money = maximizedMoney([hsa(1), hsa(2)], [1_000, 1_000], {
      ...YEAR,
      ctx: {
        ...YEAR.ctx,
        limits: {
          hsa_individual_limit: 4_300,
          hsa_family_limit: 8_550,
          hsa_catchup_limit: 1_000,
        },
      },
      people: [
        { id: 1, birthYear: 1960 },
        { id: 2, birthYear: 1960 },
      ],
    });
    expect(money[0]).toBeCloseTo(5_275, 2);
    expect(money[1]).toBeCloseTo(5_275, 2);
  });

  // One spouse 55+, one under 55: 8,550 + 1,000 = 9,550. By weight (500 : 8,000) the
  // younger one would take 8,986, past their own 8,550; the 1,000 left goes to the other.
  it("hands what a row can't take to its peers: 1,000 and 8,550 of 9,550", () => {
    const hsa = (personId: number, dollars: number) =>
      row(personId, dollars, {
        category: "hsa",
        taxTreatment: "hsa",
        hsaCoverageType: "family",
        personId,
      });
    const money = maximizedMoney([hsa(1, 500), hsa(2, 8_000)], [500, 8_000], {
      ...YEAR,
      ctx: {
        ...YEAR.ctx,
        limits: {
          hsa_individual_limit: 4_300,
          hsa_family_limit: 8_550,
          hsa_catchup_limit: 1_000,
        },
      },
      people: [
        { id: 1, birthYear: 1960 },
        { id: 2, birthYear: 1980 },
      ],
    });
    expect(money[0]).toBeCloseTo(1_000, 2);
    expect(money[1]).toBeCloseTo(8_550, 2);
  });

  // Pay 30,000; Alex is 52. The pre-tax 401(k) takes its 20,000 + 5,000 catch-up
  // room, which leaves 30,000 − 25,000 = 5,000 of pay for the IRA (IRC 219(b)(1)(B)).
  it("sizes an IRA beside a maximized pre-tax 401(k) on the pay left: 25,000 and 5,000", () => {
    const k401 = row(2, 1_000, { category: "401k" });
    const money = maximizedMoney([k401, row(1, 1_000)], [1_000, 1_000], {
      ...YEAR,
      ctx: {
        ...YEAR.ctx,
        limits: {
          ...YEAR.ctx.limits,
          "401k_employee_limit": 20_000,
          "401k_catchup_limit": 5_000,
        },
      },
      people: [{ id: 1, birthYear: 1975 }],
      wagesByPerson: new Map([[1, 30_000]]),
    });
    expect(money[0]).toBeCloseTo(25_000, 2);
    expect(money[1]).toBeCloseTo(5_000, 2);
  });

  // A joint row's room is what the household's limit leaves after the owned rows:
  // the owned row takes the 7,000, so the joint row has none.
  it("counts one room once for an owned and a joint maximize row: 7,000 and 0", () => {
    const money = maximizedMoney(
      [row(1, 1_000), row(2, 1_000, { personId: null })],
      [1_000, 1_000],
      YEAR,
    );
    expect(money[0]).toBeCloseTo(7_000, 2);
    expect(money[1]).toBeCloseTo(0, 2);
  });
});

describe("withStoredAmounts", () => {
  it("turns Auto Maximize off and keeps the rest of the row", () => {
    const [stored] = withStoredAmounts([row(1, 3_000)]);
    expect(stored!.maximize).toBeUndefined();
    expect(stored!.baseAnnual).toBe(3_000);
  });
});

describe("a gap year's Portfolio cut", () => {
  it("scales a maximize row's part and keeps its weight", () => {
    const portfolio = row(1, 4_000, { parentCategory: "Portfolio" });
    // A slot with only the field the cut reads.
    const sized = (kept: number) => ({
      slots: [{ portfolioContrib: kept } as AccumulationSlot],
    });
    let resized: ContributionSpec[] | undefined;
    fundGapYearSaving(
      [portfolio],
      0,
      sized(1_000),
      (specs) => {
        resized = specs;
        return sized(500);
      },
      (s) => (s.slots[0]!.portfolioContrib === 1_000 ? 500 : 0),
    );
    expect(resized?.[0]?.maximize).toEqual({ weight: 4_000, part: 0.5 });
  });
});
