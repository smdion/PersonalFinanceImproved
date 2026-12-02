/**
 * Tests for pure profile management, active job detection, and profile linking logic.
 * Covers: canDeleteBudgetProfile, canDeleteContributionProfile, canRemoveColumn,
 * findActiveJob, filterActiveJobs, canDeletePerformanceAccount.
 */
import { describe, it, expect } from "vitest";
import {
  canDeleteBudgetProfile,
  canDeleteContributionProfile,
  canDeleteSalaryProfile,
  canDeleteRetirementProfile,
  canRemoveColumn,
  findActiveJob,
  otherCurrentJobs,
  filterActiveJobs,
  projectionJobs,
  workingYears,
  jobYearsNote,
  canDeletePerformanceAccount,
  resolveContributionFieldDisplayState,
  type ContributionAccountActiveFields,
} from "@/lib/pure/household/profiles";

describe("canDeleteBudgetProfile", () => {
  it("allows deleting inactive profile", () => {
    expect(canDeleteBudgetProfile({ isActive: false })).toEqual({
      allowed: true,
    });
  });

  it("prevents deleting active profile", () => {
    const result = canDeleteBudgetProfile({ isActive: true });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("active");
  });
});

describe("canDeleteContributionProfile", () => {
  it("allows deleting a non-active profile when others remain", () => {
    expect(canDeleteContributionProfile(null, 5, 3)).toEqual({ allowed: true });
  });

  it("prevents deleting the only remaining profile", () => {
    // The active-profile setting must always name a real row, so the last
    // profile of a kind is undeletable — this replaced the old isDefault flag.
    const result = canDeleteContributionProfile(null, 1, 1);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("only remaining");
  });

  it("prevents deleting currently active profile", () => {
    const result = canDeleteContributionProfile(5, 5, 3);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("active");
  });

  it("allows when activeProfileId is different", () => {
    expect(canDeleteContributionProfile(3, 5, 2)).toEqual({ allowed: true });
  });
});

describe("canDeleteSalaryProfile", () => {
  it("allows deleting a non-active profile when others remain", () => {
    expect(canDeleteSalaryProfile(null, 5, 3)).toEqual({ allowed: true });
  });

  it("prevents deleting the only remaining profile", () => {
    const result = canDeleteSalaryProfile(null, 1, 1);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("only remaining");
  });

  it("prevents deleting currently active profile", () => {
    const result = canDeleteSalaryProfile(5, 5, 3);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("active");
  });

  it("has no id-0 sentinel — id 0 is just an id", () => {
    expect(canDeleteSalaryProfile(null, 0, 3).allowed).toBe(true);
  });
});

describe("canDeleteRetirementProfile", () => {
  it("allows deleting a non-active profile when others remain", () => {
    expect(canDeleteRetirementProfile(null, 5, 3)).toEqual({ allowed: true });
  });

  it("prevents deleting the only remaining profile", () => {
    const result = canDeleteRetirementProfile(null, 1, 1);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("only remaining");
  });

  it("prevents deleting currently active profile", () => {
    const result = canDeleteRetirementProfile(5, 5, 3);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("active");
  });
});

describe("canRemoveColumn", () => {
  it("allows removing when multiple columns exist", () => {
    expect(canRemoveColumn(3, 1)).toEqual({ allowed: true });
  });

  it("prevents removing the last column", () => {
    const result = canRemoveColumn(1, 0);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("last column");
  });

  it("prevents invalid column index", () => {
    const result = canRemoveColumn(3, 5);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Invalid");
  });

  it("allows removing index 0 when 2+ columns", () => {
    expect(canRemoveColumn(2, 0)).toEqual({ allowed: true });
  });
});

// A job is current from its start date through its end date (isJobCurrent).
const TODAY = new Date("2026-10-28T12:00:00");

describe("findActiveJob", () => {
  const jobs = [
    {
      id: 1,
      personId: 1,
      startDate: "2020-01-01",
      endDate: "2023-12-31",
      isSpeculative: false,
      name: "old",
    },
    {
      id: 2,
      personId: 1,
      startDate: "2024-01-01",
      endDate: null,
      isSpeculative: false,
      name: "current",
    },
    {
      id: 3,
      personId: 2,
      startDate: "2024-01-01",
      endDate: null,
      isSpeculative: false,
      name: "other",
    },
  ];

  it("finds active job for person", () => {
    expect(findActiveJob(jobs, 1, TODAY)?.name).toBe("current");
  });

  it("an earlier date finds the job held then", () => {
    expect(findActiveJob(jobs, 1, new Date("2022-06-15"))?.name).toBe("old");
  });

  it("returns undefined when no active job", () => {
    expect(findActiveJob(jobs.slice(0, 1), 1, TODAY)).toBeUndefined();
  });

  it("returns undefined for unknown person", () => {
    expect(findActiveJob(jobs, 99, TODAY)).toBeUndefined();
  });

  it("a job whose last day is later this year is still current", () => {
    const ending = [
      {
        id: 4,
        personId: 1,
        startDate: "2020-01-01",
        endDate: "2026-12-15",
        isSpeculative: false,
      },
    ];
    expect(findActiveJob(ending, 1, TODAY)).toBe(ending[0]);
  });

  it("current on its first and last day", () => {
    const job = {
      id: 5,
      personId: 1,
      startDate: "2026-10-28",
      endDate: "2026-10-28",
      isSpeculative: false,
    };
    expect(findActiveJob([job], 1, TODAY)).toBe(job);
  });

  it("a job that hasn't started isn't current", () => {
    const future = [
      {
        id: 6,
        personId: 1,
        startDate: "2027-03-01",
        endDate: null,
        isSpeculative: false,
      },
    ];
    expect(findActiveJob(future, 1, TODAY)).toBeUndefined();
  });

  it("never returns a speculative job", () => {
    const spec = [
      {
        id: 7,
        personId: 3,
        startDate: "2020-01-01",
        endDate: null,
        isSpeculative: true,
      },
    ];
    expect(findActiveJob(spec, 3, TODAY)).toBeUndefined();
  });

  it("prefers a real active job over a speculative one for the same person", () => {
    const mixed = [
      {
        id: 8,
        personId: 4,
        startDate: "2020-01-01",
        endDate: null,
        isSpeculative: true,
        name: "spec",
      },
      {
        id: 9,
        personId: 4,
        startDate: "2020-01-01",
        endDate: null,
        isSpeculative: false,
        name: "real",
      },
    ];
    expect(findActiveJob(mixed, 4, TODAY)?.name).toBe("real");
  });

  it("two current jobs: the one started first, then the lower id, in any row order", () => {
    const at = (id: number, startDate: string) => ({
      id,
      personId: 1,
      startDate,
      endDate: null,
      isSpeculative: false,
    });
    const main = at(7, "2020-01-06");
    const side = at(3, "2023-03-01");
    expect(findActiveJob([side, main], 1, TODAY)).toBe(main);
    expect(findActiveJob([main, side], 1, TODAY)).toBe(main);
    const sameDay = [at(9, "2023-03-01"), at(4, "2023-03-01")];
    expect(findActiveJob(sameDay, 1, TODAY)?.id).toBe(4);
  });

  it("otherCurrentJobs names the other current jobs beside the one picked; none with one", () => {
    const at = (id: number, employerName: string, endDate: string | null) => ({
      id,
      personId: 1,
      employerName,
      startDate: "2020-01-06",
      endDate,
      isSpeculative: false,
    });
    const jobs = [
      at(1, "Alpine", null),
      at(2, "Beacon", null),
      at(3, "Old", "2021-01-01"),
    ];
    const picked = findActiveJob(jobs, 1, TODAY)!;
    expect(otherCurrentJobs(jobs, picked, TODAY)).toEqual(["Beacon"]);
    expect(otherCurrentJobs(jobs.slice(0, 1), picked, TODAY)).toEqual([]);
  });
});

describe("filterActiveJobs", () => {
  const jobs = [
    {
      id: 1,
      startDate: "2020-01-01",
      endDate: "2022-12-31",
      isSpeculative: false,
      name: "old",
    },
    {
      id: 2,
      startDate: "2023-01-01",
      endDate: null,
      isSpeculative: false,
      name: "current",
    },
    {
      id: 3,
      startDate: "2025-06-01",
      endDate: null,
      isSpeculative: false,
      name: "future",
    },
    {
      id: 4,
      startDate: "2020-01-01",
      endDate: null,
      isSpeculative: true,
      name: "spec",
    },
  ];

  it("returns the jobs current on the date, never a speculative one", () => {
    expect(
      filterActiveJobs(jobs, new Date("2024-06-15")).map((j) => j.name),
    ).toEqual(["current"]);
  });

  it("includes a job on its last day", () => {
    expect(
      filterActiveJobs(jobs, new Date("2022-12-31T18:00:00")).map(
        (j) => j.name,
      ),
    ).toContain("old");
  });
});

describe("projectionJobs", () => {
  let nextId = 1;
  const job = (
    personId: number,
    startDate: string,
    endDate: string | null,
    name: string,
  ) => ({
    id: nextId++,
    personId,
    startDate,
    endDate,
    isSpeculative: false,
    name,
  });

  it("each person's current job, else the next one they start", () => {
    const jobs = [
      job(1, "2020-01-01", null, "a-current"),
      job(1, "2028-01-01", null, "a-later"),
      job(2, "2015-01-01", "2025-06-30", "b-old"),
      job(2, "2027-03-01", null, "b-next"),
      job(2, "2029-03-01", null, "b-after"),
      job(3, "2010-01-01", "2020-01-01", "c-retired"),
    ];
    expect(projectionJobs(jobs, TODAY).map((j) => j.name)).toEqual([
      "a-current",
      "b-next",
    ]);
  });
});

describe("workingYears", () => {
  it("whole years from a later start to the last day's year", () => {
    expect(
      workingYears({ startDate: "2027-03-01", endDate: "2031-06-30" }, TODAY),
    ).toEqual({ start: 2027, end: 2031 });
  });

  it("already working: no start; no end date: no end", () => {
    expect(
      workingYears({ startDate: "2020-01-01", endDate: "2026-12-15" }, TODAY),
    ).toEqual({ start: null, end: 2026 });
    expect(
      workingYears({ startDate: "2020-01-01", endDate: null }, TODAY),
    ).toBeNull();
  });
});

describe("jobYearsNote", () => {
  it("names each person's job dates, counted in whole years", () => {
    const names: Record<number, string> = { 1: "Alex", 2: "Sam" };
    expect(
      jobYearsNote(
        { 1: { start: null, end: 2027 }, 2: { start: 2028, end: null } },
        (id) => names[id]!,
      ),
    ).toBe(
      "Alex's job ends in 2027; Sam's job starts in 2028 — counted in whole years, except a job ending in the retirement year, when that is after this year, which counts its months.",
    );
    expect(jobYearsNote({}, () => "")).toBeNull();
  });
});

describe("canDeletePerformanceAccount", () => {
  it("allows deletion when no references", () => {
    expect(canDeletePerformanceAccount(0)).toEqual({ allowed: true });
  });

  it("prevents deletion with references", () => {
    const result = canDeletePerformanceAccount(5);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("5 performance record");
    expect(result.reason).toContain("Deactivate");
  });
});

describe("resolveContributionFieldDisplayState", () => {
  it("has no value when the profile carries no entry at all", () => {
    expect(resolveContributionFieldDisplayState(null)).toEqual({
      hasValue: false,
      isDisabled: false,
      value: undefined,
      methodSuffix: "",
    });
  });

  it("treats an explicit zero value as a real, configured entry", () => {
    const state = resolveContributionFieldDisplayState({
      contributionValue: "0",
      contributionMethod: "percent_of_salary",
    });
    expect(state.hasValue).toBe(true);
    expect(state.isDisabled).toBe(false);
    expect(state.value).toBe("0");
    expect(state.methodSuffix).toBe("%");
  });

  it("flags isDisabled only when isActive is explicitly false", () => {
    const state = resolveContributionFieldDisplayState({
      contributionValue: "500",
      contributionMethod: "fixed_monthly",
      isActive: false,
    });
    expect(state.hasValue).toBe(true);
    expect(state.isDisabled).toBe(true);
    expect(state.methodSuffix).toBe("");
  });

  it("leaves methodSuffix empty for non-percent methods", () => {
    const state = resolveContributionFieldDisplayState({
      contributionValue: "100",
      contributionMethod: "fixed_per_period",
    });
    expect(state.methodSuffix).toBe("");
  });

  it("has no value when an entry exists only for an unrelated field (e.g. a custom display name)", () => {
    // Reachable via the Profile Manager's "Custom name..." field, which can
    // patch displayNameCustom onto an account that was never given a
    // contribution value. hasValue must key off contributionValue itself,
    // not "does an entry object exist" — otherwise this cell falls through
    // to rendering the literal string "undefined" (see git history/PR for
    // the live bug this regression test locks in).
    // displayNameCustom isn't part of the narrow ContributionAccountActiveFields
    // type this function reads, but real stored entries carry it alongside
    // these fields — build it as a loosely-typed record to simulate that.
    const entry: Record<string, unknown> = { displayNameCustom: "Custom name" };
    const state = resolveContributionFieldDisplayState(
      entry as ContributionAccountActiveFields,
    );
    expect(state.hasValue).toBe(false);
    expect(state.isDisabled).toBe(false);
    expect(state.value).toBeUndefined();
  });
});
