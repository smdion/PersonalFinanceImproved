/** The HSA coverage an IRS limit reads. Invented rows only. */
import { describe, it, expect } from "vitest";
import {
  combinedCoverage,
  limitCoverage,
  othersPriorYear,
  personLimitCoverage,
  sharesHouseholdLimit,
} from "@/lib/pure/contributions/limit-coverage";

const hsa = (personId: number | null, hsaCoverageType: string | null) => ({
  personId,
  accountType: "hsa",
  hsaCoverageType,
});

describe("combinedCoverage", () => {
  it("is Family when any coverage is, else the first one given", () => {
    expect(combinedCoverage(["self_only", "family"])).toBe("family");
    expect(combinedCoverage([null, "self_only"])).toBe("self_only");
    expect(combinedCoverage([null, null])).toBeNull();
    expect(combinedCoverage([])).toBeNull();
  });
});

describe("sharesHouseholdLimit", () => {
  it("is one shared limit when married with either spouse on Family", () => {
    expect(sharesHouseholdLimit("hsa", "MFJ", ["self_only", "family"])).toBe(
      true,
    );
  });

  it("is not shared for a single filer, with no Family, or for a type with no coverage variant", () => {
    expect(sharesHouseholdLimit("hsa", "Single", ["family"])).toBe(false);
    expect(sharesHouseholdLimit("hsa", "MFJ", ["self_only", null])).toBe(false);
    expect(sharesHouseholdLimit("401k", "MFJ", ["family"])).toBe(false);
  });
});

describe("limitCoverage", () => {
  it("married with one spouse on Family: every limit is sized at Family", () => {
    const c = limitCoverage("hsa", "MFJ", [
      hsa(1, "self_only"),
      hsa(2, "family"),
    ]);
    expect(c.sharedFamily).toBe(true);
    expect(c.limitFor(1)).toBe("family");
    expect(c.limitFor(2)).toBe("family");
  });

  it("a row with no coverage stored is sized at Family when its group shares a Family limit", () => {
    const c = limitCoverage("hsa", "MFJ", [hsa(1, null), hsa(2, "family")]);
    expect(c.byPerson.get(1)).toBeNull();
    expect(c.limitFor(1)).toBe("family");
  });

  it("unmarried: each person at their own coverage, Family if any of their rows is", () => {
    const c = limitCoverage("hsa", "Single", [
      hsa(1, "self_only"),
      hsa(1, "family"),
      hsa(2, "self_only"),
      hsa(null, null),
    ]);
    expect(c.sharedFamily).toBe(false);
    expect(c.limitFor(1)).toBe("family");
    expect(c.limitFor(2)).toBe("self_only");
    expect(c.limitFor(3)).toBeNull();
    expect(c.limitFor(null)).toBeNull();
  });

  it("joint rows: Family only when the limit is shared, never from the joint rows' own coverage", () => {
    const rows = [
      hsa(1, "self_only"),
      hsa(2, "self_only"),
      hsa(null, "family"),
      hsa(null, null),
    ];
    const single = limitCoverage("hsa", "Single", rows);
    expect(single.joint).toBe("family");
    expect(single.limitFor(null)).toBeNull();
    expect(limitCoverage("hsa", "MFJ", rows).limitFor(null)).toBe("family");
  });

  it("reads only the rows of the type's limit group, and no coverage for a type without a variant", () => {
    const rows = [
      hsa(1, "self_only"),
      { ...hsa(2, "family"), accountType: "401k" },
    ];
    expect(limitCoverage("hsa", "MFJ", rows).limitFor(1)).toBe("self_only");
    const k = limitCoverage("401k", "MFJ", rows);
    expect(k.matters).toBe(false);
    expect(k.limitFor(2)).toBeNull();
  });
});

describe("personLimitCoverage", () => {
  const rows = [hsa(1, "self_only"), hsa(2, "family")];

  it("is the coverage the person's limit is sized at, the spouse's rows included", () => {
    const married = { rows, filingStatus: "MFJ", personId: 1 };
    expect(personLimitCoverage("hsa", married)).toBe("family");
    expect(
      personLimitCoverage("hsa", { ...married, filingStatus: "Single" }),
    ).toBe("self_only");
  });

  it("is null for a key with no IRS limit", () => {
    expect(
      personLimitCoverage("brokerage", {
        rows,
        filingStatus: "MFJ",
        personId: 1,
      }),
    ).toBeNull();
  });
});

describe("othersPriorYear", () => {
  /** Made-up 2025 limits: family 8,000, self-only 4,000, catch-up 1,000. */
  const limits = {
    hsa_family_limit: 8000,
    hsa_individual_limit: 4000,
    hsa_catchup_limit: 1000,
  };
  const withPriorYear = (
    row: ReturnType<typeof hsa>,
    amount: string,
    year = 2025,
  ) => ({ ...row, priorYearContribAmount: amount, priorYearContribYear: year });
  const household = (
    rows: Parameters<typeof othersPriorYear>[1]["rows"],
    filingStatus = "MFJ",
    samBirth = "1985-06-01",
  ) => ({
    rows,
    filingStatus,
    personId: 1,
    priorYear: {
      year: 2025,
      limits,
      people: [
        { id: 1, dateOfBirth: "1984-06-01" },
        { id: 2, dateOfBirth: samBirth },
      ],
    },
  });

  it("is the other spouse's prior-year money under a family limit both share", () => {
    const rows = [
      withPriorYear(hsa(1, "self_only"), "1000"),
      withPriorYear(hsa(2, "family"), "2500"),
    ];
    expect(othersPriorYear("hsa", household(rows))).toBe(2500);
  });

  it("leaves out the part a spouse's own catch-up holds, and money for another year", () => {
    const rows = [
      withPriorYear(hsa(2, "family"), "2500"),
      withPriorYear(hsa(2, "family"), "700", 2024),
    ];
    // Spouse 2 is 55 at the end of 2025: 1,000 of the 2,500 is their own catch-up's.
    expect(othersPriorYear("hsa", household(rows, "MFJ", "1970-06-01"))).toBe(
      1500,
    );
  });

  it("is 0 when no family limit is shared, and for a type with no IRS limit", () => {
    const rows = [
      withPriorYear(hsa(1, "self_only"), "1000"),
      withPriorYear(hsa(2, "family"), "2500"),
    ];
    expect(othersPriorYear("hsa", household(rows, "Single"))).toBe(0);
    expect(othersPriorYear("brokerage", household(rows))).toBe(0);
  });

  it("is unknown (null) when a spouse with money has a limit the year can't size", () => {
    const rows = [withPriorYear(hsa(2, "family"), "2500")];
    const noCatchup = { hsa_family_limit: 8000, hsa_individual_limit: 4000 };
    const old = household(rows, "MFJ", "1970-06-01");
    const unsized = {
      ...old,
      priorYear: { ...old.priorYear, limits: noCatchup },
    };
    expect(othersPriorYear("hsa", unsized)).toBeNull();
  });
});
