/** IRS-limit caps on contributions. Invented figures only. */
import { describe, it, expect } from "vitest";
import {
  capContributionsByLimitGroup,
  accountGroupLimits,
} from "@/lib/pure/contributions/contribution-caps";
import type {
  CapPerson,
  CapRow,
} from "@/lib/pure/contributions/contribution-caps.types";

const limits = {
  "401k_employee_limit": 20000,
  "401k_catchup_limit": 7000,
  "401k_super_catchup_limit": 10000,
  ira_limit: 6000,
  ira_catchup_limit: 1000,
  hsa_individual_limit: 4000,
  hsa_family_limit: 8000,
  hsa_catchup_limit: 1000,
};
const TAX_YEAR = 2030;

let nextId = 1;
function row(
  over: Partial<CapRow> & Pick<CapRow, "personId" | "accountType">,
): CapRow {
  return {
    id: nextId++,
    hsaCoverageType: null,
    employeeAnnual: 0,
    employerAnnual: 0,
    reducesCompensation: false,
    ...over,
  };
}
/** A person who is `age` at Dec 31 of the tax year. */
function person(
  id: number,
  age: number | null,
  wages: number | null = 100000,
): CapPerson {
  return { id, birthYear: age === null ? null : TAX_YEAR - age, wages };
}
function cap(
  rows: CapRow[],
  people: CapPerson[],
  filingStatus = "Single",
  lim: Record<string, number> = limits,
) {
  return capContributionsByLimitGroup(rows, {
    taxYear: TAX_YEAR,
    filingStatus,
    limits: lim,
    people,
  }).byRow;
}

describe("capContributionsByLimitGroup — 401(k) group", () => {
  it("leaves a contribution within the limit alone", () => {
    const r = row({ personId: 1, accountType: "401k", employeeAnnual: 15000 });
    const out = cap([r], [person(1, 40)]).get(r.id)!;
    expect(out).toEqual({
      group: "401k",
      annual: 15000,
      cappedAnnual: 15000,
      overBy: 0,
      limit: 20000,
      maxEmployee: 20000,
      othersShare: 0,
      reason: null,
    });
  });

  it("caps one person's Roth + Traditional rows by one factor", () => {
    const trad = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 15000,
    });
    const roth = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 10000,
    });
    const out = cap([trad, roth], [person(1, 40)]);
    const t = out.get(trad.id)!;
    const ro = out.get(roth.id)!;
    expect(t.cappedAnnual + ro.cappedAnnual).toBeCloseTo(20000, 2);
    expect(t.cappedAnnual / ro.cappedAnnual).toBeCloseTo(15000 / 10000, 6);
    expect(t.reason).toBe("over-limit");
    expect(t.overBy).toBeCloseTo(3000, 2);
  });

  it("shares one 402(g) limit across a 401(k) and a 403(b) at two employers", () => {
    const a = row({ personId: 1, accountType: "401k", employeeAnnual: 15000 });
    const b = row({ personId: 1, accountType: "403b", employeeAnnual: 15000 });
    const out = cap([a, b], [person(1, 40)]);
    expect(out.get(a.id)!.cappedAnnual).toBeCloseTo(10000, 2);
    expect(out.get(b.id)!.cappedAnnual).toBeCloseTo(10000, 2);
  });

  it("caps each spouse against their own limit — one's excess never hides in the other's room", () => {
    const a = row({ personId: 1, accountType: "401k", employeeAnnual: 25000 });
    const b = row({ personId: 2, accountType: "401k", employeeAnnual: 5000 });
    const out = cap([a, b], [person(1, 40), person(2, 40)], "MFJ");
    expect(out.get(a.id)!.cappedAnnual).toBe(20000);
    expect(out.get(b.id)!.cappedAnnual).toBe(5000);
  });

  it("does not count employer match toward the 402(g) limit", () => {
    const r = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 20000,
      employerAnnual: 9000,
    });
    expect(cap([r], [person(1, 40)]).get(r.id)!.cappedAnnual).toBe(20000);
  });

  it.each([
    [49, 20000],
    [50, 27000],
    [59, 27000],
    [60, 30000],
    [63, 30000],
    [64, 27000],
  ])("age %i at Dec 31 → limit %i", (age, limit) => {
    const r = row({ personId: 1, accountType: "401k", employeeAnnual: 40000 });
    const out = cap([r], [person(1, age)]).get(r.id)!;
    expect(out.limit).toBe(limit);
    expect(out.cappedAnnual).toBe(limit);
  });
});

describe("capContributionsByLimitGroup — HSA", () => {
  it("counts employer money toward the limit and cuts only the employee part", () => {
    const r = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 4000,
      employerAnnual: 1000,
    });
    const out = cap([r], [person(1, 40)]).get(r.id)!;
    expect(out.cappedAnnual).toBe(3000);
    expect(out.limit).toBe(4000);
  });

  it("employer money alone over the limit leaves the employee nothing", () => {
    const r = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 1000,
      employerAnnual: 5000,
    });
    expect(cap([r], [person(1, 40)]).get(r.id)!.cappedAnnual).toBe(0);
  });

  it("married with family coverage on either side: both spouses share one family limit", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 6000,
    });
    const b = row({
      personId: 2,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 6000,
    });
    const out = cap([a, b], [person(1, 40), person(2, 40)], "MFJ");
    expect(
      out.get(a.id)!.cappedAnnual + out.get(b.id)!.cappedAnnual,
    ).toBeCloseTo(8000, 2);
    expect(out.get(a.id)!.cappedAnnual).toBeCloseTo(4000, 2);
  });

  it("a spouse's 55+ catch-up is their own, on top of the shared family limit", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 6000,
    });
    const b = row({
      personId: 2,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 6000,
    });
    const out = cap([a, b], [person(1, 55), person(2, 54)], "MFJ");
    const ca = out.get(a.id)!.cappedAnnual;
    const cb = out.get(b.id)!.cappedAnnual;
    // 8,000 shared + spouse 1's 1,000 catch-up = 9,000.
    expect(ca + cb).toBeCloseTo(9000, 2);
    // Spouse 1's catch-up stays theirs: 1,000 + half of the shared cut.
    expect(ca).toBeCloseTo(1000 + 5000 * (8000 / 11000), 2);
    expect(out.get(a.id)!.limit).toBe(9000);
    expect(out.get(b.id)!.limit).toBe(8000);
  });

  it("unmarried: each person up to their own coverage's limit", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 8000,
    });
    const b = row({
      personId: 2,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 8000,
    });
    const out = cap([a, b], [person(1, 40), person(2, 40)], "HOH");
    expect(out.get(a.id)!.cappedAnnual).toBe(8000);
    expect(out.get(b.id)!.cappedAnnual).toBe(8000);
  });

  it("married, both self-only: per person", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 5000,
    });
    const b = row({
      personId: 2,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 1000,
    });
    const out = cap([a, b], [person(1, 40), person(2, 40)], "MFJ");
    expect(out.get(a.id)!.cappedAnnual).toBe(4000);
    expect(out.get(b.id)!.cappedAnnual).toBe(1000);
  });

  it.each([
    [
      "MFJ",
      [
        // Each spouse's othersShare: the other's money past their own catch-up.
        [4800, 1200, 8000, 4800, 3200, "over-limit"],
        [2400, 600, 9000, 3200, 4800, "over-limit"],
        [800, 200, 9000, 3200, 4800, "over-limit"],
        [0, 2000, 9000, 0, 0, "no-owner"],
      ],
      9000,
    ],
    [
      "Single",
      [
        [4000, 2000, 4000, 4000, 0, "over-limit"],
        [3000, 0, 9000, 8000, 0, null],
        [1000, 0, 9000, 8000, 0, null],
        [2000, 0, 13000, 4000, 0, "no-owner"],
      ],
      13000,
    ],
  ] as const)(
    "a mixed household (%s): Self Only, Family, no coverage and joint rows, every field pinned",
    (filingStatus, expected, groupLimit) => {
      const hsa = { accountType: "hsa" } as const;
      const rows = [
        row({
          ...hsa,
          personId: 1,
          hsaCoverageType: "self_only",
          employeeAnnual: 6000,
        }),
        row({
          ...hsa,
          personId: 2,
          hsaCoverageType: "family",
          employeeAnnual: 3000,
          employerAnnual: 1000,
        }),
        row({ ...hsa, personId: 2, employeeAnnual: 1000 }),
        row({ ...hsa, personId: null, employeeAnnual: 2000 }),
      ];
      const out = capContributionsByLimitGroup(rows, {
        taxYear: TAX_YEAR,
        filingStatus,
        limits,
        people: [person(1, 40), person(2, 56)],
      });
      expect(rows.map((r) => out.byRow.get(r.id))).toEqual(
        expected.map(
          (
            [cappedAnnual, overBy, limit, maxEmployee, othersShare, reason],
            k,
          ) => ({
            group: "hsa",
            annual: rows[k]!.employeeAnnual,
            cappedAnnual,
            overBy,
            limit,
            maxEmployee,
            othersShare,
            reason,
          }),
        ),
      );
      expect(out.groupLimits).toEqual(new Map([["hsa", groupLimit]]));
    },
  );

  it("an HSA with no coverage type: capped at the self-only limit and flagged", () => {
    const r = row({ personId: 1, accountType: "hsa", employeeAnnual: 99000 });
    const out = cap([r], [person(1, 40)]).get(r.id)!;
    expect(out.cappedAnnual).toBe(4000);
    expect(out.reason).toBe("no-coverage");
    expect(out.limit).toBe(4000);
  });
});

describe("capContributionsByLimitGroup — IRA compensation bound", () => {
  it("caps at the lower of the limit and compensation", () => {
    const r = row({ personId: 1, accountType: "ira", employeeAnnual: 6000 });
    const out = cap([r], [person(1, 40, 2500)]).get(r.id)!;
    expect(out.cappedAnnual).toBe(2500);
    expect(out.reason).toBe("over-compensation");
  });

  it("married filing jointly: a spousal IRA uses the couple's combined compensation", () => {
    const a = row({ personId: 1, accountType: "ira", employeeAnnual: 6000 });
    const b = row({ personId: 2, accountType: "ira", employeeAnnual: 6000 });
    const out = cap([a, b], [person(1, 40, 50000), person(2, 40, 0)], "MFJ");
    expect(out.get(a.id)!.cappedAnnual).toBe(6000);
    expect(out.get(b.id)!.cappedAnnual).toBe(6000);
    const low = cap([a, b], [person(1, 40, 9000), person(2, 40, 0)], "MFJ");
    expect(
      low.get(a.id)!.cappedAnnual + low.get(b.id)!.cappedAnnual,
    ).toBeCloseTo(9000, 2);
  });

  it("unknown compensation: capped at the limit only", () => {
    const r = row({ personId: 1, accountType: "ira", employeeAnnual: 9000 });
    const out = cap([r], [person(1, 40, null)]).get(r.id)!;
    expect(out.cappedAnnual).toBe(6000);
    expect(out.reason).toBe("over-limit");
  });
});

describe("capContributionsByLimitGroup — not capped", () => {
  it("flags a year without the limit", () => {
    const r = row({ personId: 1, accountType: "401k", employeeAnnual: 99000 });
    const { "401k_employee_limit": _, ...noLimit } = limits;
    expect(cap([r], [person(1, 40)], "Single", noLimit).get(r.id)!.reason).toBe(
      "no-limit-data",
    );
  });

  it("leaves types without an IRS limit untouched", () => {
    const r = row({
      personId: 1,
      accountType: "brokerage",
      employeeAnnual: 99000,
    });
    expect(cap([r], [person(1, 40)]).get(r.id)!).toMatchObject({
      cappedAnnual: 99000,
      limit: null,
      reason: null,
    });
  });
});

describe("capContributionsByLimitGroup — unknown birth year", () => {
  it("caps at the most any age allows and flags the row", () => {
    const r = row({ personId: 1, accountType: "401k", employeeAnnual: 99000 });
    expect(cap([r], [person(1, null)]).get(r.id)!).toMatchObject({
      cappedAnnual: 30000, // base + the larger (super) catch-up
      reason: "no-birth-date",
    });
  });

  it("still caps a shared family HSA when one spouse's birth year is unknown", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 20000,
    });
    const b = row({ personId: 2, accountType: "hsa", employeeAnnual: 100 });
    const out = cap([a, b], [person(1, 40), person(2, null)], "MFJ");
    // Spouse 2 gets the largest catch-up as their own room, so the 100
    // fits there; spouse 1 is held to the shared family limit.
    expect(out.get(a.id)!.cappedAnnual).toBe(8000);
    expect(out.get(a.id)!.reason).toBe("over-limit");
    expect(out.get(b.id)!).toMatchObject({
      cappedAnnual: 100,
      reason: "no-birth-date",
    });
  });

  it("still applies the compensation bound to an IRA", () => {
    const r = row({ personId: 1, accountType: "ira", employeeAnnual: 5000 });
    expect(cap([r], [person(1, null, 0)]).get(r.id)!.cappedAnnual).toBe(0);
  });
});

describe("capContributionsByLimitGroup — the most a person can put in", () => {
  it("is the limit less employer money that counts", () => {
    const r = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: 1000,
      employerAnnual: 1500,
    });
    expect(cap([r], [person(1, 40)]).get(r.id)!.maxEmployee).toBe(2500);
  });

  it("in a shared family HSA, is what the other spouse leaves", () => {
    const a = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 3000,
    });
    const b = row({
      personId: 2,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 2000,
      employerAnnual: 1000,
    });
    const out = cap([a, b], [person(1, 40), person(2, 40)], "MFJ");
    expect(out.get(a.id)!.maxEmployee).toBe(5000); // 8,000 − 3,000 of spouse 2's
    expect(out.get(b.id)!.maxEmployee).toBe(4000); // 8,000 − 3,000 − 1,000 employer
    expect(out.get(a.id)!.othersShare).toBe(3000); // spouse 2's 2,000 + 1,000 employer
    expect(out.get(b.id)!.othersShare).toBe(3000); // spouse 1's 3,000
  });

  it("is the same on each of a person's rows in the group", () => {
    const a = row({ personId: 1, accountType: "401k", employeeAnnual: 5000 });
    const b = row({ personId: 1, accountType: "403b", employeeAnnual: 5000 });
    const out = cap([a, b], [person(1, 40)]);
    expect(out.get(a.id)!.maxEmployee).toBe(20000);
    expect(out.get(b.id)!.maxEmployee).toBe(20000);
    expect(out.get(a.id)!.group).toBe("401k");
  });
});

describe("capContributionsByLimitGroup — employer money over the limit", () => {
  it("flags employer money alone over the limit, even with no employee money", () => {
    const r = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employerAnnual: 5000,
    });
    expect(cap([r], [person(1, 40)]).get(r.id)!).toMatchObject({
      cappedAnnual: 0,
      maxEmployee: 0,
      reason: "employer-over-limit",
    });
  });
});

describe("capContributionsByLimitGroup — 415(c) at two employers", () => {
  const lim415 = {
    "401k_employee_limit": 24500,
    "401k_catchup_limit": 8000,
    "401k_super_catchup_limit": 11250,
    "401k_total_additions_limit": 72000,
  };
  /** A $10,000 deferral at a $200,000 job with `employerAnnual` of employer money. */
  const plan = (job: number, employerAnnual: number) =>
    row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 10000,
      employerAnnual,
      employer: { key: job, pay: 200000 },
    });
  const a = plan(1, 60000);
  const b = plan(2, 65000);
  // A: 72,000 − 60,000 = 12,000 fits; B: 72,000 − 65,000 = 7,000 kept, 3,000 over. Each row's
  // most is its own employer's room plus the $10,000 configured at the other employer.
  it.each([
    ["A first", [a, b]],
    ["B first", [b, a]],
  ])("the same caps whichever employer comes first (%s)", (_, rows) => {
    const r = cap(rows, [person(1, 40, 400000)], "Single", lim415);
    expect(r.get(a.id)!).toMatchObject({
      cappedAnnual: 10000,
      overBy: 0,
      maxEmployee: 22000,
    });
    expect(r.get(b.id)!).toMatchObject({
      cappedAnnual: 7000,
      overBy: 3000,
      maxEmployee: 17000,
    });
  });
});

describe("capContributionsByLimitGroup — 402(g) room a pay bound frees", () => {
  const lim415 = {
    "401k_employee_limit": 24500,
    "401k_catchup_limit": 8000,
    "401k_super_catchup_limit": 11250,
    "401k_total_additions_limit": 72000,
  };
  const plan = (job: number, pay: number, deferred: number) =>
    row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: deferred,
      employer: { key: job, pay },
    });
  const capped = (rows: CapRow[]) => {
    const r = cap(rows, [person(1, 45, 300000)], "Single", lim415);
    return rows.map((x) => r.get(x.id)!.cappedAnnual);
  };
  it("goes to the plan still under its pay: one factor on the rest", () => {
    // 49,000 asked against 24,500. A is held to its 5,000 pay; one factor f on B:
    // 5,000 + 24,500 f = 24,500, so B keeps 19,500.
    const [a, b] = capped([plan(1, 5000, 24500), plan(2, 100000, 24500)]);
    expect(a).toBeCloseTo(5000, 2);
    expect(b).toBeCloseTo(19500, 2);
  });
  it("is shared pro rata by the plans still under their pay", () => {
    // A held to 5,000; B and C share 19,500 at one factor: 30,000 f = 19,500, f = 0.65.
    const [a, b, c] = capped([
      plan(1, 5000, 20000),
      plan(2, 100000, 20000),
      plan(3, 100000, 10000),
    ]);
    expect(a).toBeCloseTo(5000, 2);
    expect(b).toBeCloseTo(13000, 2);
    expect(c).toBeCloseTo(6500, 2);
  });
  it("leaves a cut that no pay bound changes as it was", () => {
    // A's 20,000 pay is over its share (24,500 × 24,500 / 34,500 = 17,398.55): one factor.
    const [a, b] = capped([plan(1, 20000, 24500), plan(2, 100000, 10000)]);
    expect(a).toBeCloseTo(17398.55, 2);
    expect(b).toBeCloseTo(7101.45, 2);
  });
});

describe("capContributionsByLimitGroup — money already in from an ended job", () => {
  const ended = (key: number, pay: number) => ({
    employer: { key, pay },
    alreadyIn: true as const,
  });
  it("is never cut for the job held now; over on its own, it shows over", () => {
    const earlier = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 25000,
      ...ended(1, 60000),
    });
    const now = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 5000,
      employer: { key: 2, pay: 60000 },
    });
    const r = cap([now, earlier], [person(1, 40)]);
    expect(r.get(earlier.id)!).toMatchObject({
      cappedAnnual: 20000,
      overBy: 5000,
    });
    expect(r.get(now.id)!.cappedAnnual).toBe(0);
  });

  it("an ended plan's 415(c) excess uses the catch-up first, whatever the row order", () => {
    // 52, catch-up 7,000. Ended job: pay 20,000, 20,000 deferred, 5,000 employer: 5,000 past
    // its 415(c) bound is catch-up, 2,000 left. Job now: 70,000 employer leaves 2,000 under
    // 72,000, so it keeps 2,000 + the 2,000 catch-up left = 4,000 (402(g) alone allows 7,000).
    const lim = { ...limits, "401k_total_additions_limit": 72000 };
    const earlier = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 20000,
      employerAnnual: 5000,
      ...ended(1, 20000),
    });
    const now = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 10000,
      employerAnnual: 70000,
      employer: { key: 2, pay: 100000 },
    });
    const r = cap([now, earlier], [person(1, 52, 120000)], "Single", lim);
    expect(r.get(earlier.id)!.cappedAnnual).toBe(20000);
    expect(r.get(now.id)!.cappedAnnual).toBeCloseTo(4000, 2);
  });

  it("an ended plan over its 415(c) ceiling on its own is held to it and shows over", () => {
    // 40, no catch-up. Ended job: 20,000 deferred and 60,000 employer against 72,000 leaves
    // 12,000 of the deferrals, 8,000 over. The 8,000 returned frees 402(g) room (Rev. Proc. 2021-30
    // § 6.06(2)): 20,000 − 12,000 = 8,000 left, so the job now keeps all its 5,000.
    const lim = { ...limits, "401k_total_additions_limit": 72000 };
    const earlier = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 20000,
      employerAnnual: 60000,
      ...ended(1, 100000),
    });
    const now = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 5000,
      employer: { key: 2, pay: 60000 },
    });
    const r = cap([now, earlier], [person(1, 40)], "Single", lim);
    expect(r.get(earlier.id)!).toMatchObject({
      cappedAnnual: 12000,
      overBy: 8000,
    });
    expect(r.get(now.id)!.cappedAnnual).toBeCloseTo(5000, 2);
  });

  it("a joint row's is never cut either: the row held now takes what the limit leaves", () => {
    // One person, 40: the household's IRA limit is 6,000. An ended job's joint row put
    // in 2,000, so the joint row held now keeps 6,000 − 2,000 = 4,000 of its 7,500.
    const earlier = row({
      personId: null,
      accountType: "ira",
      employeeAnnual: 2000,
      ...ended(1, 60000),
    });
    const now = row({
      personId: null,
      accountType: "ira",
      employeeAnnual: 7500,
    });
    const r = cap([now, earlier], [person(1, 40)]);
    expect(r.get(earlier.id)!.cappedAnnual).toBe(2000);
    expect(r.get(now.id)!.cappedAnnual).toBe(4000);
  });

  it("a joint row's over the household's limit on its own shows over", () => {
    // The ended job's joint row put in 7,000 against the household's 6,000: it shows
    // 1,000 over, as an owned row's would, and the joint row held now keeps nothing.
    const earlier = row({
      personId: null,
      accountType: "ira",
      employeeAnnual: 7000,
      ...ended(1, 60000),
    });
    const now = row({
      personId: null,
      accountType: "ira",
      employeeAnnual: 500,
    });
    const r = cap([now, earlier], [person(1, 40)]);
    expect(r.get(earlier.id)!).toMatchObject({
      cappedAnnual: 6000,
      overBy: 1000,
    });
    expect(r.get(now.id)!.cappedAnnual).toBe(0);
  });

  it("a joint row's room prices the cut rows' match at their own factor, whatever the row order", () => {
    // Person 1, self-only HSA 4,000: an ended job put in 500; the plan held now matches 1 per
    // dollar on 5,000, so it keeps 1,750 (1,750 + 1,750 + 500 = 4,000). Person 2 put in 1,000.
    // The household's 8,000 leaves the joint row 8,000 − 4,000 − 1,000 = 3,000.
    const hsa = (personId: number | null, employeeAnnual: number) =>
      row({
        personId,
        accountType: "hsa",
        hsaCoverageType: "self_only",
        employeeAnnual,
      });
    const earlier = { ...hsa(1, 500), ...ended(1, 60000) };
    const now = { ...hsa(1, 5000), employerAnnual: 5000 };
    const other = hsa(2, 1000);
    const joint = hsa(null, 3500);
    const out = capContributionsByLimitGroup([earlier, now, other, joint], {
      taxYear: TAX_YEAR,
      filingStatus: "Single",
      limits,
      people: [person(1, 40), person(2, 40)],
      employerAt: (ids, f) => (ids.includes(now.id) ? 5000 * f : 0),
    }).byRow;
    expect(out.get(earlier.id)!.cappedAnnual).toBe(500);
    expect(out.get(now.id)!.cappedAnnual).toBeCloseTo(1750, 2);
    expect(out.get(joint.id)!.cappedAnnual).toBeCloseTo(3000, 2);
  });

  it("an IRA's pay bound never cuts it: the row held now takes what the pay leaves", () => {
    // Pay 5,000. The ended job's IRA row put in 3,000; the IRA limit leaves the row held now
    // 3,000 of its 4,000, and the pay bound 5,000 − 3,000 = 2,000.
    const earlier = row({
      personId: 1,
      accountType: "ira",
      employeeAnnual: 3000,
      ...ended(1, 60000),
    });
    const now = row({ personId: 1, accountType: "ira", employeeAnnual: 4000 });
    const r = cap([earlier, now], [person(1, 40, 5000)]);
    expect(r.get(earlier.id)!.cappedAnnual).toBe(3000);
    expect(r.get(now.id)!).toMatchObject({
      cappedAnnual: 2000,
      reason: "over-compensation",
    });
  });

  it("an IRA's money already in over the pay on its own is held to it and shows over", () => {
    // Pay 2,000, and the ended job's IRA row put in 3,000: it keeps 2,000, the row held now none.
    const earlier = row({
      personId: 1,
      accountType: "ira",
      employeeAnnual: 3000,
      ...ended(1, 60000),
    });
    const now = row({ personId: 1, accountType: "ira", employeeAnnual: 1000 });
    const r = cap([earlier, now], [person(1, 40, 2000)]);
    expect(r.get(earlier.id)!).toMatchObject({
      cappedAnnual: 2000,
      overBy: 1000,
      reason: "over-compensation",
    });
    expect(r.get(now.id)!.cappedAnnual).toBe(0);
  });
});

describe("capContributionsByLimitGroup — an HSA held to the months it covers", () => {
  const hsaRow = (personId: number, coverage: string, annual: number) =>
    row({
      personId,
      accountType: "hsa",
      hsaCoverageType: coverage,
      employeeAnnual: annual,
    });
  const JAN_TO_JUN = 0b111111;
  it("self-only, covered January to June: half the 4,000 limit", () => {
    const r = hsaRow(1, "self_only", 3000);
    const p = { ...person(1, 40), coveredMonths: JAN_TO_JUN };
    expect(cap([r], [p]).get(r.id)!.cappedAnnual).toBe(2000);
  });
  it("a 401(k) isn't held to the HSA's months", () => {
    const r = row({ personId: 1, accountType: "401k", employeeAnnual: 15000 });
    const p = { ...person(1, 40), coveredMonths: JAN_TO_JUN };
    expect(cap([r], [p]).get(r.id)!.cappedAnnual).toBe(15000);
  });
  it("family: the shared base at the months either spouse is covered", () => {
    const a = hsaRow(1, "family", 5000);
    const b = hsaRow(2, "family", 5000);
    const half = (id: number) => ({
      ...person(id, 40),
      coveredMonths: JAN_TO_JUN,
    });
    const total = (people: CapPerson[]) => {
      const r = cap([a, b], people, "MFJ");
      return r.get(a.id)!.cappedAnnual + r.get(b.id)!.cappedAnnual;
    };
    // One spouse covered all year: the whole 8,000 family limit.
    expect(total([half(1), person(2, 40)])).toBeCloseTo(8000, 2);
    // Both January to June: half of it.
    expect(total([half(1), half(2)])).toBeCloseTo(4000, 2);
  });
  it("family, held by a joint row: the base at the months either spouse is covered", () => {
    // January to June and July to December: covered all year between them, so the whole 8,000.
    const joint = hsaRow(1, "family", 10000);
    const jointRow = { ...joint, personId: null };
    const people = [
      { ...person(1, 40), coveredMonths: 0b111111 },
      { ...person(2, 40), coveredMonths: 0b111111000000 },
    ];
    expect(
      cap([jointRow], people, "MFJ").get(joint.id)!.cappedAnnual,
    ).toBeCloseTo(8000, 2);
  });
});

describe("capContributionsByLimitGroup — spousal IRA and compensation", () => {
  it("funds a non-earning spouse's IRA from the other spouse's pay", () => {
    const r = row({ personId: 2, accountType: "ira", employeeAnnual: 6000 });
    const out = cap([r], [person(1, 40, 100000), person(2, 40, 0)], "MFJ");
    expect(out.get(r.id)!).toMatchObject({ cappedAnnual: 6000, reason: null });
  });

  it("married filing jointly, equal pay: neither spouse has less, so each is held to their own (IRC 219(c)(2))", () => {
    const a = row({ personId: 1, accountType: "ira", employeeAnnual: 6000 });
    const b = row({ personId: 2, accountType: "ira", employeeAnnual: 1000 });
    const out = cap([a, b], [person(1, 40, 4000), person(2, 40, 4000)], "MFJ");
    expect(out.get(a.id)!).toMatchObject({
      cappedAnnual: 4000,
      maxEmployee: 4000,
      reason: "over-compensation",
    });
    expect(out.get(b.id)!).toMatchObject({
      cappedAnnual: 1000,
      maxEmployee: 4000,
    });
  });

  it("takes capped pre-tax payroll money off compensation", () => {
    const k = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 25000, // capped to 20,000
      reducesCompensation: true,
    });
    const ira = row({ personId: 1, accountType: "ira", employeeAnnual: 6000 });
    const out = cap([k, ira], [person(1, 40, 24000)]);
    expect(out.get(ira.id)!).toMatchObject({
      cappedAnnual: 4000, // 24,000 − 20,000
      maxEmployee: 4000,
      reason: "over-compensation",
    });
  });

  it("married filing jointly with anyone's pay unknown: no compensation bound", () => {
    const r = row({ personId: 2, accountType: "ira", employeeAnnual: 6000 });
    const out = cap([r], [person(1, 40, null), person(2, 40, 0)], "MFJ");
    expect(out.get(r.id)!.cappedAnnual).toBe(6000);
  });
});

describe("capContributionsByLimitGroup — joint rows", () => {
  it("holds a joint row to the room the household's limits leave, flagged for an owner", () => {
    const own = row({
      personId: 1,
      accountType: "401k",
      employeeAnnual: 15000,
    });
    const joint = row({
      personId: null,
      accountType: "401k",
      employeeAnnual: 99000,
    });
    const out = cap([own, joint], [person(1, 40), person(2, 50)], "MFJ");
    // Household 20,000 + 27,000 = 47,000, less person 1's own 15,000.
    expect(out.get(joint.id)!).toMatchObject({
      cappedAnnual: 32000,
      limit: 47000,
      maxEmployee: 32000,
      reason: "no-owner",
    });
    expect(out.get(own.id)!.cappedAnnual).toBe(15000);
  });

  it("with no people to size a limit, a joint row keeps its amount", () => {
    const joint = row({
      personId: null,
      accountType: "401k",
      employeeAnnual: 5000,
    });
    const out = cap([joint], [], "MFJ");
    expect(out.get(joint.id)?.cappedAnnual ?? 5000).toBe(5000);
  });

  it("a joint row within the household's room keeps its amount but stays flagged", () => {
    const joint = row({
      personId: null,
      accountType: "ira",
      employeeAnnual: 3000,
    });
    expect(cap([joint], [person(1, 40, null)]).get(joint.id)!).toMatchObject({
      cappedAnnual: 3000,
      reason: "no-owner",
    });
  });

  it("a joint family HSA, married: the family limit plus each spouse's catch-up, less employer money", () => {
    const joint = row({
      personId: null,
      accountType: "hsa",
      hsaCoverageType: "family",
      employeeAnnual: 20000,
      employerAnnual: 1000,
    });
    const out = cap([joint], [person(1, 56), person(2, 40)], "MFJ");
    expect(out.get(joint.id)!.cappedAnnual).toBe(8000); // 8,000 + 1,000 − 1,000
  });

  it("a joint HSA with no coverage type: the household's self-only limits", () => {
    const joint = row({
      personId: null,
      accountType: "hsa",
      employeeAnnual: 20000,
    });
    expect(cap([joint], [person(1, 40)]).get(joint.id)!).toMatchObject({
      cappedAnnual: 4000,
      maxEmployee: 4000,
      reason: "no-owner",
    });
  });
});

describe("group limits — every shared limit counted once", () => {
  const ctx = (people: CapPerson[], filingStatus = "MFJ") => ({
    taxYear: TAX_YEAR,
    filingStatus,
    limits,
    people,
  });

  it("one person with a 401(k) and a 403(b): their limit once", () => {
    const { groupLimits } = capContributionsByLimitGroup(
      [
        row({ personId: 1, accountType: "401k", employeeAnnual: 1000 }),
        row({ personId: 1, accountType: "403b", employeeAnnual: 1000 }),
      ],
      ctx([person(1, 40)], "Single"),
    );
    expect(groupLimits.get("401k")).toBe(20000);
  });

  it("two spouses: each one's own limit, catch-up by age", () => {
    const { groupLimits } = capContributionsByLimitGroup(
      [
        row({ personId: 1, accountType: "401k", employeeAnnual: 1000 }),
        row({ personId: 2, accountType: "401k", employeeAnnual: 1000 }),
      ],
      ctx([person(1, 40), person(2, 61)]),
    );
    expect(groupLimits.get("401k")).toBe(20000 + 30000);
  });

  it("a shared family HSA: the base once plus each spouse's catch-up", () => {
    const { groupLimits } = capContributionsByLimitGroup(
      [
        row({
          personId: 1,
          accountType: "hsa",
          hsaCoverageType: "family",
          employeeAnnual: 1000,
        }),
        row({ personId: 2, accountType: "hsa", employeeAnnual: 1000 }),
      ],
      ctx([person(1, 56), person(2, 57)]),
    );
    expect(groupLimits.get("hsa")).toBe(8000 + 1000 + 1000);
  });

  it("joint rows: the whole household's limit", () => {
    const { groupLimits } = capContributionsByLimitGroup(
      [
        row({ personId: 1, accountType: "401k", employeeAnnual: 1000 }),
        row({ personId: null, accountType: "401k", employeeAnnual: 1000 }),
      ],
      ctx([person(1, 40), person(2, 40)]),
    );
    expect(groupLimits.get("401k")).toBe(40000);
  });

  it("from who holds which account: the same limits, no money needed", () => {
    const out = accountGroupLimits(
      [
        { personId: 1, accountType: "401k", hsaCoverageType: null },
        { personId: 2, accountType: "403b", hsaCoverageType: null },
        { personId: 1, accountType: "hsa", hsaCoverageType: "family" },
      ],
      ctx([person(1, 40), person(2, 55)]),
    );
    expect(out.get("401k")).toBe(20000 + 27000);
    // Married, family coverage: the family base once; person 2 (55) holds
    // no HSA, so no catch-up of theirs.
    expect(out.get("hsa")).toBe(8000);
    expect(out.has("ira")).toBe(false); // nobody holds one
  });
});

describe("capContributionsByLimitGroup — an HSA match that moves with the contribution", () => {
  /** k × min(employee, M): a match of k per dollar, up to M of employee money. */
  const solve = (k: number, M: number, employee: number) => {
    const r = row({
      personId: 1,
      accountType: "hsa",
      hsaCoverageType: "self_only",
      employeeAnnual: employee,
      employerAnnual: k * Math.min(employee, M),
    });
    const out = capContributionsByLimitGroup([r], {
      taxYear: TAX_YEAR,
      filingStatus: "Single",
      limits,
      people: [person(1, 40)],
      employerAt: (_ids, f) => k * Math.min(employee * f, M),
    }).byRow.get(r.id)!;
    return out;
  };

  it.each([
    [0.5, 1e9, 4000 / 1.5],
    [1, 1e9, 2000],
    [2, 1e9, 4000 / 3],
    [1, 500, 3500], // the match stops at 500: 4,000 − 500
    [2, 500, 3000],
  ])(
    "match %d per dollar up to %d: employee + its match fill the 4,000 limit exactly",
    (k, M, expected) => {
      const out = solve(k, M, 5000);
      expect(out.cappedAnnual).toBeCloseTo(expected, 2);
      expect(out.maxEmployee).toBeCloseTo(expected, 2);
      // Never over the limit once the match is figured on the capped amount.
      expect(
        out.cappedAnnual + k * Math.min(out.cappedAnnual, M),
      ).toBeLessThanOrEqual(4000 + 0.01);
    },
  );

  it("under the limit with its match: untouched, and the most it could be is solved too", () => {
    const out = solve(1, 1e9, 1500);
    expect(out.cappedAnnual).toBe(1500);
    expect(out.reason).toBeNull();
    expect(out.maxEmployee).toBeCloseTo(2000, 2);
  });
});
