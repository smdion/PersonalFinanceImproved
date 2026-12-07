/**
 * Salary Profiles router + helpers.
 *
 * Covers CRUD, delete guards (last-remaining, globally-active, Plan-pinned),
 * and the complete-entry encoding: a profile's `salaries` map is jobId →
 * COMPLETE entry (`{salary, bonusPercent, bonusMultiplier,
 * monthsInBonusYear}`, all four, always). A job either has a real entry or
 * (no key at all) the profile says nothing about it and it contributes $0 —
 * there is no partial/pinned state and no live fallback, because a job has
 * no salary of its own to fall back to.
 */
import "./setup-mocks";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import { vi, describe, it, expect } from "vitest";

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

import {
  createTestCallerFor,
  adminSession,
  seedPerson,
  seedJob,
  createViewerSessionWithPermissions,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { eq, and } from "drizzle-orm";
import {
  applySalaryProfileRow,
  resolveCompensation,
} from "@/lib/pure/household/compensation";
import { fetchSalaryProfile } from "@/server/data/salaries";
import { loadAndApplySalaryProfile } from "@/server/services/profiles/salary-profile";
import { canDeleteSalaryProfile } from "@/lib/pure/household/profiles";
import { salaryProfileRouter } from "@/server/routers/salary-profiles";
import { settingsRouter } from "@/server/routers/settings";

const createTestCaller = createTestCallerFor({
  salaryProfile: salaryProfileRouter,
  settings: settingsRouter,
});

/** A complete entry — every field required, matching the stored shape. */
function entry(overrides: Partial<SalaryEntry> = {}): SalaryEntry {
  return {
    salary: 0,
    bonusPercent: 0,
    bonusMultiplier: 1,
    monthsInBonusYear: 12,
    bonusOverride: null,
    payPeriod: "biweekly",
    payWeek: "na",
    anchorPayDate: null,
    budgetPeriodsPerMonth: null,
    w4FilingStatus: "MFJ",
    w4Box2cChecked: false,
    additionalFedWithholding: 0,
    bonusMonth: null,
    bonusDayOfMonth: null,
    extraPaycheckRouting: null,
    ...overrides,
  };
}

function seedSalaryProfile(
  db: Parameters<typeof seedPerson>[0],
  overrides: Partial<typeof sqliteSchema.salaryProfiles.$inferInsert> = {},
) {
  return db
    .insert(sqliteSchema.salaryProfiles)
    .values({
      name: "Test Salary Profile",
      salaries: {},
      ...overrides,
    })
    .returning({ id: sqliteSchema.salaryProfiles.id })
    .get().id;
}

describe("salaryProfile router", () => {
  describe("list", () => {
    it("returns real rows only — no synthetic id-0 entry", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        // The 0008 migration seeds exactly one ordinary baseline row.
        const seeded = await caller.salaryProfile.list();
        expect(seeded).toHaveLength(1);
        expect(seeded[0]!.id).toBeGreaterThan(0);
        expect(seeded[0]!.pinnedCount).toBe(0);

        seedSalaryProfile(db, { name: "Another" });
        const profiles = await caller.salaryProfile.list();
        expect(profiles.map((p: { id: number }) => p.id)).not.toContain(0);
        expect(profiles).toHaveLength(2);
      } finally {
        cleanup();
      }
    });

    it("counts jobs with an entry, sums only their salaries", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        seedSalaryProfile(db, {
          name: "Mixed",
          salaries: {
            "1": entry({ salary: 150000 }),
            "2": entry({ salary: 160000 }),
          },
        });

        const profiles = await caller.salaryProfile.list();
        const p = profiles.find((x: { name: string }) => x.name === "Mixed");
        expect(p).toBeDefined();
        expect(p!.pinnedCount).toBe(2);
        expect(p!.pinnedSalaryTotal).toBe(310000);
      } finally {
        cleanup();
      }
    });
  });

  describe("getById", () => {
    it("reports a job's complete entry as its effective salary", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, {
          employerName: "TestCorp",
          annualSalary: "100000",
        });
        const profileId = seedSalaryProfile(db, {
          name: "Raise",
          salaries: { [String(jobId)]: entry({ salary: 200000 }) },
        });

        const result = await caller.salaryProfile.getById({ id: profileId });
        expect(result).not.toBeNull();
        expect(result!.salaryDetails.length).toBe(1);
        const sd = result!.salaryDetails[0]!;
        expect(sd.personName).toBe("Alex");
        expect(sd.employerName).toBe("TestCorp");
        expect(sd.hasEntry).toBe(true);
        expect(sd.salary).toBe(200000);
        expect(sd.effectiveSalary).toBe(200000);
      } finally {
        cleanup();
      }
    });

    it("never defaults the selected job to the speculative one, even though both have no endDate", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const realJobId = seedJob(db, personId, {
          employerName: "RealCorp",
          annualSalary: "120000",
          startDate: "2020-01-01",
        });
        // Created AFTER the real job (more recent startDate), the way the
        // auto-provisioning migration/people.create would — this is exactly
        // the ordering that would wrongly win a naive "most recent job with
        // no endDate" default-selection.
        seedJob(db, personId, {
          employerName: "Speculative (What-If Planning)",
          annualSalary: "0",
          startDate: "2026-01-01",
          isSpeculative: true,
        });
        const profileId = seedSalaryProfile(db, {
          name: "Fresh",
          salaries: { [String(realJobId)]: entry({ salary: 120000 }) },
        });

        const result = await caller.salaryProfile.getById({ id: profileId });
        const sd = result!.salaryDetails[0]!;
        expect(sd.jobId).toBe(realJobId);
        expect(sd.employerName).toBe("RealCorp");
        // The speculative job still shows up as a pickable option.
        expect(
          sd.jobOptions.some((jo: { employerName: string }) =>
            jo.employerName.includes("Speculative"),
          ),
        ).toBe(true);
      } finally {
        cleanup();
      }
    });

    it("reports $0/no entry for a job the profile doesn't mention", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        seedJob(db, personId, { annualSalary: "120000" });
        const profileId = seedSalaryProfile(db, {
          name: "Empty",
          salaries: {},
        });

        const result = await caller.salaryProfile.getById({ id: profileId });
        const sd = result!.salaryDetails[0]!;
        expect(sd.hasEntry).toBe(false);
        expect(sd.salary).toBe(0);
        expect(sd.effectiveSalary).toBe(0);
      } finally {
        cleanup();
      }
    });

    it("returns null for an unknown id (0 is no id: refused, never a sentinel)", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        expect(await caller.salaryProfile.getById({ id: 9999 })).toBeNull();
        await expect(
          caller.salaryProfile.getById({ id: 0 }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      } finally {
        cleanup();
      }
    });
  });

  describe("create / update", () => {
    it("creates a profile with explicit complete entries", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const job = String(seedJob(db, await seedPerson(db, "Alex")));
        const profile = await caller.salaryProfile.create({
          name: "Full Entries",
          description: "Has one job",
          salaries: {
            [job]: entry({ salary: 150000 }),
          },
        });
        expect(profile.name).toBe("Full Entries");
        const s = profile.salaries as Record<
          string,
          { salary: number; bonusPercent: number }
        >;
        expect(s[job]).toEqual(entry({ salary: 150000 }));
      } finally {
        cleanup();
      }
    });

    it("defaults to empty — never inherits another profile's entries", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const alex = await seedPerson(db, "Alex");
        const sam = await seedPerson(db, "Sam");
        // An existing profile with entries must not leak into the new one.
        seedSalaryProfile(db, {
          name: "Loaded",
          salaries: { [String(alex)]: entry({ salary: 999999 }) },
        });

        const profile = await caller.salaryProfile.create({ name: "Fresh" });
        expect(profile.description).toBeNull();
        expect(profile.salaries).toEqual({});
        expect(sam).toBeGreaterThan(0);
      } finally {
        cleanup();
      }
    });

    it("updates entries on an existing profile", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const job = String(seedJob(db, await seedPerson(db, "Alex")));
        const profileId = seedSalaryProfile(db, { name: "EntryUpdate" });
        const updated = await caller.salaryProfile.update({
          id: profileId,
          salaries: { [job]: entry({ salary: 200000 }) },
        });
        expect((updated.salaries as Record<string, unknown>)[job]).toEqual(
          entry({ salary: 200000 }),
        );
      } finally {
        cleanup();
      }
    });

    it("the migration-seeded baseline profile is an ordinary, editable row", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const [seeded] = await caller.salaryProfile.list();
        const job = String(seedJob(db, await seedPerson(db, "Alex")));
        const renamed = await caller.salaryProfile.update({
          id: seeded!.id,
          name: "My Baseline",
          salaries: { [job]: entry({ salary: 123456 }) },
        });
        expect(renamed.name).toBe("My Baseline");
        expect((renamed.salaries as Record<string, unknown>)[job]).toEqual(
          entry({ salary: 123456 }),
        );
      } finally {
        cleanup();
      }
    });

    it("throws when updating a profile that does not exist", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        await expect(
          caller.salaryProfile.update({ id: 9999, name: "x" }),
        ).rejects.toThrow("Profile not found");
      } finally {
        cleanup();
      }
    });
  });

  // w4FilingStatus/w4Box2cChecked write-time bracket validation — moved
  // here from contribution-profiles.test.ts (Stage B: these fields are
  // Salary-Profile-owned now, the Contribution Profile `jobs` bucket that
  // used to carry them is deleted).
  describe("write-time bracket validation for w4FilingStatus/w4Box2cChecked", () => {
    it("accepts a complete entry whose filing status has a matching bracket row", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "BracketOk");
        const jobId = seedJob(db, personId);

        const profile = await caller.salaryProfile.create({
          name: "Bracket OK",
          salaries: {
            [String(jobId)]: entry({ w4FilingStatus: "Single" }),
          },
        });
        expect(profile).toBeDefined();
      } finally {
        cleanup();
      }
    });

    it("rejects a filing-status/checkbox combination with no matching bracket row for the current tax year", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "BracketMissing");
        const jobId = seedJob(db, personId);

        // Delete the one bracket row this combination would otherwise
        // resolve to, guaranteeing a genuine miss regardless of which
        // years happen to be seeded.
        const taxYear = new Date().getFullYear();
        db.delete(sqliteSchema.taxBrackets)
          .where(
            and(
              eq(sqliteSchema.taxBrackets.taxYear, taxYear),
              eq(sqliteSchema.taxBrackets.filingStatus, "HOH"),
              eq(sqliteSchema.taxBrackets.w4Checkbox, true),
            ),
          )
          .run();

        await expect(
          caller.salaryProfile.create({
            name: "Bracket Missing",
            salaries: {
              [String(jobId)]: entry({
                w4FilingStatus: "HOH",
                w4Box2cChecked: true,
              }),
            },
          }),
        ).rejects.toThrow(/tax bracket/i);
      } finally {
        cleanup();
      }
    });
  });

  describe("delete", () => {
    it("deletes an unreferenced profile when others remain", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        // A migration-seeded profile already exists, so this one is deletable.
        const profileId = seedSalaryProfile(db, { name: "Doomed" });
        expect(await caller.salaryProfile.delete({ id: profileId })).toEqual({
          ok: true,
        });
        expect(
          await caller.salaryProfile.getById({ id: profileId }),
        ).toBeNull();
      } finally {
        cleanup();
      }
    });

    it("refuses to delete the last remaining profile", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        const [only] = await caller.salaryProfile.list();
        await expect(
          caller.salaryProfile.delete({ id: only!.id }),
        ).rejects.toThrow("only remaining");
      } finally {
        cleanup();
      }
    });

    it("refuses to delete a profile a Plan uses", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const profileId = seedSalaryProfile(db, { name: "Pinned" });
        db.insert(sqliteSchema.scenarios)
          .values({
            name: "My Plan",
            salaryProfileId: profileId,
          })
          .run();

        await expect(
          caller.salaryProfile.delete({ id: profileId }),
        ).rejects.toThrow("used by Plan");
      } finally {
        cleanup();
      }
    });

    it("refuses an id no integer column holds as a field error, on both databases", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        for (const id of [2_147_483_648, 1.5, 0]) {
          await expect(
            caller.salaryProfile.delete({ id }),
          ).rejects.toMatchObject({ code: "BAD_REQUEST" });
          await expect(
            caller.salaryProfile.getById({ id }),
          ).rejects.toMatchObject({ code: "BAD_REQUEST" });
        }
      } finally {
        cleanup();
      }
    });
  });

  // ── SET ACTIVE ──
  // Regression coverage: same bug/fix as contributionProfile.setActive —
  // activating used to write through the adminProcedure-gated
  // settings.appSettings.upsert, silently no-op-ing for a household member
  // holding only the (shared) contributionProfile permission.

  describe("setActive", () => {
    it("writes the target profile id to app_settings", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const profileId = seedSalaryProfile(db, { name: "To Activate" });

        const result = await caller.salaryProfile.setActive({
          id: profileId,
        });
        expect(result).toEqual({ ok: true });

        const settings = await caller.settings.appSettings.list();
        const row = settings.find(
          (s: { key: string }) => s.key === "active_salary_profile_id",
        );
        expect(row?.value).toBe(profileId);
      } finally {
        cleanup();
      }
    });

    it("throws for a non-existent profile id", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        await expect(
          caller.salaryProfile.setActive({ id: 999_999 }),
        ).rejects.toThrow("Profile not found");
      } finally {
        cleanup();
      }
    });

    it("succeeds for a non-admin session holding only the contributionProfile permission", async () => {
      const { caller, db, cleanup } = await createTestCaller(
        createViewerSessionWithPermissions(["contributionProfile"]),
      );
      try {
        const profileId = seedSalaryProfile(db, { name: "Non-Admin Target" });
        const result = await caller.salaryProfile.setActive({
          id: profileId,
        });
        expect(result).toEqual({ ok: true });
      } finally {
        cleanup();
      }
    });

    it("id: null clears the active-profile app_settings row instead of silently no-op'ing (advisor-caught 2026-09-01)", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const profileId = seedSalaryProfile(db, { name: "To Clear" });
        await caller.salaryProfile.setActive({ id: profileId });
        let settings = await caller.settings.appSettings.list();
        expect(
          settings.find(
            (s: { key: string }) => s.key === "active_salary_profile_id",
          )?.value,
        ).toBe(profileId);

        const result = await caller.salaryProfile.setActive({ id: null });
        expect(result).toEqual({ ok: true });

        settings = await caller.settings.appSettings.list();
        expect(
          settings.find(
            (s: { key: string }) => s.key === "active_salary_profile_id",
          ),
        ).toBeUndefined();
      } finally {
        cleanup();
      }
    });
  });

  it("the routing refresh skips an entry whose job is gone and refreshes the others", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const personId = await seedPerson(db, "Alex");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      const routing = {
        rules: [
          { from: "2026-01", to: null, splits: [{ goalId: 1, pct: 100 }] },
        ],
        overrides: [],
        baseNetPayPerCheck: 1,
        payPeriod: "biweekly" as const,
        anchorPayDate: "2025-01-03",
      };
      const gone = "987654";
      const id = seedSalaryProfile(db, {
        name: "Invented refresh",
        salaries: {
          [String(jobId)]: entry({ extraPaycheckRouting: routing }),
          [gone]: entry({ extraPaycheckRouting: routing }),
        },
      });
      await caller.salaryProfile.setActive({ id });
      await caller.salaryProfile.patchEntry({
        id,
        jobId,
        fields: { salary: 150000 },
      });
      const stored = db
        .select()
        .from(sqliteSchema.salaryProfiles)
        .where(eq(sqliteSchema.salaryProfiles.id, id))
        .get()!.salaries as Record<
        string,
        { extraPaycheckRouting: { baseNetPayPerCheck: number } }
      >;
      expect(
        stored[String(jobId)]!.extraPaycheckRouting.baseNetPayPerCheck,
      ).not.toBe(1);
      expect(stored[gone]!.extraPaycheckRouting.baseNetPayPerCheck).toBe(1);
    } finally {
      cleanup();
    }
  });

  describe("duplicate", () => {
    it("copies entries into a new profile, nulling extraPaycheckRouting", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, {
          employerName: "TestCorp",
          annualSalary: "100000",
        });
        const sourceId = seedSalaryProfile(db, {
          name: "Source",
          description: "original",
          salaries: {
            [String(jobId)]: entry({
              salary: 150000,
              extraPaycheckRouting: {
                rules: [
                  {
                    from: "2026-01",
                    to: null,
                    splits: [{ goalId: 1, pct: 100 }],
                  },
                ],
                overrides: [],
                baseNetPayPerCheck: 3000,
                payPeriod: "biweekly",
                anchorPayDate: "2025-01-03",
              },
            }),
          },
        });

        const created = await caller.salaryProfile.duplicate({
          sourceProfileId: sourceId,
          name: "Clone",
        });

        expect(created.name).toBe("Clone");
        expect(created.description).toBe("original");
        const cloned = created.salaries as Record<
          string,
          { salary: number; extraPaycheckRouting: unknown }
        >;
        expect(cloned[String(jobId)]!.salary).toBe(150000);
        expect(cloned[String(jobId)]!.extraPaycheckRouting).toBeNull();

        // Source is untouched.
        const source = await caller.salaryProfile.getById({ id: sourceId });
        expect(
          (
            source!.salaryDetails.find((sd) => sd.jobId === jobId) as {
              extraPaycheckRouting?: unknown;
            }
          )?.extraPaycheckRouting,
        ).not.toBeNull();
      } finally {
        cleanup();
      }
    });

    it("copies an entry it can't read as stored, routing and all", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const readable = seedJob(db, personId);
        const unreadable = seedJob(db, personId);
        const sourceId = seedSalaryProfile(db, {
          salaries: {
            [String(readable)]: entry({ salary: 1 }),
            // eslint-disable-next-line no-restricted-syntax -- a stored entry of another shape, as the column can hold it
            [String(unreadable)]: 7 as unknown as SalaryEntry,
          },
        });
        vi.spyOn(console, "log").mockImplementation(() => {});
        const created = await caller.salaryProfile.duplicate({
          sourceProfileId: sourceId,
          name: "Clone of odd",
        });
        expect(created.salaries).toEqual({
          [String(readable)]: entry({ salary: 1 }),
          [String(unreadable)]: 7,
        });
      } finally {
        cleanup();
        vi.restoreAllMocks();
      }
    });

    it("refuses to copy a profile whose saved salaries can't be read at all, and writes nothing", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const sourceId = seedSalaryProfile(db, {
          name: "Odd root",
          // eslint-disable-next-line no-restricted-syntax -- a stored root of another shape, as the column can hold it
          salaries: [1] as unknown as Record<string, SalaryEntry>,
        });
        vi.spyOn(console, "log").mockImplementation(() => {});
        const before = db.select().from(sqliteSchema.salaryProfiles).all();
        await expect(
          caller.salaryProfile.duplicate({
            sourceProfileId: sourceId,
            name: "Clone of odd root",
          }),
        ).rejects.toThrow(
          "The saved salaries in Salary Profile \"Odd root\" can't be read by this version of Ledgr, so it can't be copied.",
        );
        expect(db.select().from(sqliteSchema.salaryProfiles).all()).toEqual(
          before,
        );
      } finally {
        cleanup();
        vi.restoreAllMocks();
      }
    });

    it("throws when the source profile doesn't exist", async () => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        await expect(
          caller.salaryProfile.duplicate({
            sourceProfileId: 999999,
            name: "Clone",
          }),
        ).rejects.toThrow("Source profile not found");
      } finally {
        cleanup();
      }
    });
  });

  describe("patchEntry / removeEntry", () => {
    it("patches a single field without disturbing sibling fields", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, {
          salaries: {
            [String(jobId)]: entry({ salary: 150000, bonusPercent: 0.1 }),
          },
        });

        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: { salary: 175000 },
        });

        const saved = (
          updated.salaries as Record<
            string,
            { salary: number; bonusPercent: number }
          >
        )[String(jobId)]!;
        expect(saved.salary).toBe(175000);
        expect(saved.bonusPercent).toBe(0.1);
      } finally {
        cleanup();
      }
    });

    // Money in stored JSON is whole cents: a set bonus of 1,234.567 saves as 1,234.57, set for
    // the request's household year (TEST_NOW, 2026).
    it("saves a set bonus to the cent, for this year", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, {
          salaries: { [String(jobId)]: entry({ salary: 100000 }) },
        });
        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: { bonusOverride: 1234.567 },
        });
        expect(updated.salaries[String(jobId)]?.bonusOverride).toEqual({
          amount: 1234.57,
          year: 2026,
        });
      } finally {
        cleanup();
      }
    });

    it("keeps a sent set bonus's year", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, {
          salaries: { [String(jobId)]: entry({ salary: 100000 }) },
        });
        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: { bonusOverride: { amount: 2_000, year: 2025 } },
        });
        expect(updated.salaries[String(jobId)]?.bonusOverride).toEqual({
          amount: 2_000,
          year: 2025,
        });
      } finally {
        cleanup();
      }
    });

    it("reads past an entry's key from a newer Ledgr and keeps it on a patch", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        // A newer Ledgr's entry: one key this version doesn't know.
        const newer = { ...entry({ salary: 150000 }), stockGrants: 3 };
        const profileId = seedSalaryProfile(db, {
          name: "Newer keys",
          salaries: { [String(jobId)]: newer },
        });
        const listed = await caller.salaryProfile.list();
        expect(
          listed.find((p: { name: string }) => p.name === "Newer keys")!
            .pinnedSalaryTotal,
        ).toBe(150000);

        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: { salary: 175000 },
        });
        expect(
          (updated.salaries as Record<string, Record<string, unknown>>)[
            String(jobId)
          ],
        ).toMatchObject({ salary: 175000, stockGrants: 3 });
      } finally {
        cleanup();
      }
    });

    it("leaves out an entry it can't read, names it, and keeps it stored through every write", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const readable = seedJob(db, personId, { employerName: "Readable Co" });
        const unreadable = seedJob(db, personId, { employerName: "Odd Co" });
        // An entry of another shape: a pay schedule this version doesn't know.
        const odd = { ...entry({ salary: 99000 }), payPeriod: "fortnightly" };
        const profileId = seedSalaryProfile(db, {
          name: "Mixed",
          salaries: {
            [String(readable)]: entry({ salary: 80000 }),
            // eslint-disable-next-line no-restricted-syntax -- a stored entry of another shape, as the column can hold it
            [String(unreadable)]: odd as unknown as SalaryEntry,
          },
        });

        const detail = await caller.salaryProfile.getById({ id: profileId });
        expect(Object.keys(detail!.salaries)).toEqual([String(readable)]);
        expect(detail!.notes).toEqual([
          expect.stringContaining(
            'salary for Odd Co in Salary Profile "Mixed"',
          ),
        ]);
        expect(detail).not.toHaveProperty("unreadable.entries");

        const stored = async () =>
          db
            .select()
            .from(sqliteSchema.salaryProfiles)
            .where(eq(sqliteSchema.salaryProfiles.id, profileId))
            .get()!.salaries[String(unreadable)];
        await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId: readable,
          fields: { salary: 85000 },
        });
        expect(await stored()).toEqual(odd);
        await caller.salaryProfile.update({
          id: profileId,
          salaries: { [String(readable)]: entry({ salary: 86000 }) },
        });
        expect(await stored()).toEqual(odd);
        await caller.salaryProfile.removeEntry({
          id: profileId,
          jobId: readable,
        });
        expect(await stored()).toEqual(odd);

        // A save that sets that job replaces it.
        await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId: unreadable,
          fields: entry({ salary: 70000 }),
        });
        expect(await stored()).toMatchObject({
          salary: 70000,
          payPeriod: "biweekly",
        });
      } finally {
        cleanup();
      }
    });

    it("creates a brand-new entry when patching a job with no existing entry", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, { salaries: {} });

        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: entry({ salary: 90000 }),
        });

        const saved = (updated.salaries as Record<string, { salary: number }>)[
          String(jobId)
        ];
        expect(saved).toBeDefined();
        expect(saved!.salary).toBe(90000);
      } finally {
        cleanup();
      }
    });

    it("rejects a merged entry missing a required field", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, { salaries: {} });

        // No existing entry to merge onto, and the patch alone is missing
        // required fields (payPeriod, w4FilingStatus, etc.) — the merged
        // result can't validate as a complete entry.
        await expect(
          caller.salaryProfile.patchEntry({
            id: profileId,
            jobId,
            fields: { salary: 90000 },
          }),
        ).rejects.toThrow("Invalid salary entry after patch");
      } finally {
        cleanup();
      }
    });

    it("unset clears a nullable field back to null", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, {
          salaries: {
            [String(jobId)]: entry({
              salary: 150000,
              bonusOverride: { amount: 5000, year: 2026 },
            }),
          },
        });

        const updated = await caller.salaryProfile.patchEntry({
          id: profileId,
          jobId,
          fields: { bonusOverride: null },
        });

        const saved = (
          updated.salaries as Record<string, { bonusOverride: number | null }>
        )[String(jobId)]!;
        expect(saved.bonusOverride).toBeNull();
      } finally {
        cleanup();
      }
    });

    it("throws for a non-existent profile", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        await expect(
          caller.salaryProfile.patchEntry({
            id: 999999,
            jobId,
            fields: { salary: 90000 },
          }),
        ).rejects.toThrow("Profile not found");
      } finally {
        cleanup();
      }
    });

    it("removeEntry deletes the job's entry entirely", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        const profileId = seedSalaryProfile(db, {
          salaries: { [String(jobId)]: entry({ salary: 150000 }) },
        });

        const updated = await caller.salaryProfile.removeEntry({
          id: profileId,
          jobId,
        });

        expect(
          (updated.salaries as Record<string, unknown>)[String(jobId)],
        ).toBeUndefined();
      } finally {
        cleanup();
      }
    });

    it("removeEntry throws for a non-existent profile", async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const personId = await seedPerson(db, "Alex");
        const jobId = seedJob(db, personId, { annualSalary: "100000" });
        await expect(
          caller.salaryProfile.removeEntry({ id: 999999, jobId }),
        ).rejects.toThrow("Profile not found");
      } finally {
        cleanup();
      }
    });
  });
});

describe("canDeleteSalaryProfile", () => {
  it("blocks the last remaining profile and the globally-active one", () => {
    expect(canDeleteSalaryProfile(null, 1, 1).allowed).toBe(false);
    expect(canDeleteSalaryProfile(5, 5, 3).allowed).toBe(false);
    expect(canDeleteSalaryProfile(5, 6, 3).allowed).toBe(true);
    expect(canDeleteSalaryProfile(null, 6, 3).allowed).toBe(true);
  });
});

describe("salary profile merge helpers", () => {
  // Keys are jobIds — a Salary Profile targets a specific job's terms, not
  // "whichever job this person currently has".
  const profile = {
    id: 1,
    name: "Raise",
    description: null,
    salaries: {
      "101": entry({ salary: 200000 }),
      "102": entry({ salary: 90000 }),
    },
    createdAt: new Date(),
  };

  it("builds a jobId-keyed map from the profile's entries", () => {
    const map = applySalaryProfileRow(profile);
    expect(map.get(101)?.salary).toBe(200000);
    expect(map.get(102)?.salary).toBe(90000);
  });

  it("has no key at all for a job the profile doesn't mention", () => {
    const map = applySalaryProfileRow(profile);
    expect(map.has(103)).toBe(false);
    expect([...map.keys()].sort()).toEqual([101, 102]);
  });

  it("is an empty map for a profile with no entries at all", () => {
    expect(applySalaryProfileRow({ ...profile, salaries: {} }).size).toBe(0);
  });

  it("is an empty map for a null/undefined profile", () => {
    expect(applySalaryProfileRow(null).size).toBe(0);
    expect(applySalaryProfileRow(undefined).size).toBe(0);
  });

  it("treats null/undefined as 'no profile selected', a missing id as not found", async () => {
    const { rawDb, cleanup } = await createTestCaller(adminSession);
    try {
      expect(await fetchSalaryProfile(rawDb, null)).toBeNull();
      expect(await fetchSalaryProfile(rawDb, undefined)).toBeNull();
      // 0 is no longer a sentinel — it's just an id that doesn't exist.
      expect(await fetchSalaryProfile(rawDb, 0)).toBeNull();

      expect((await loadAndApplySalaryProfile(rawDb, null)).size).toBe(0);
      expect((await loadAndApplySalaryProfile(rawDb, 9999)).size).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("loads a stored profile into a jobId-keyed map", async () => {
    const { db, rawDb, cleanup } = await createTestCaller(adminSession);
    try {
      const profileId = seedSalaryProfile(db, {
        name: "Loaded",
        salaries: {
          "201": entry({ salary: 200000 }),
          "202": entry({ salary: 90000 }),
        },
      });
      const map = await loadAndApplySalaryProfile(rawDb, profileId);
      expect(map.get(201)?.salary).toBe(200000);
      expect(map.get(202)?.salary).toBe(90000);
      expect(map.has(203)).toBe(false);
    } finally {
      cleanup();
    }
  });
});

describe("resolveCompensation — the single definition of pay under a profile", () => {
  it("no entry: salary and bonus are both zero", () => {
    const c = resolveCompensation(new Map(), 1, 2026);
    expect(c).toMatchObject({ salary: 0, bonus: 0, totalComp: 0 });
  });

  it("a complete entry resolves salary and bonus together", () => {
    const map = new Map([[1, entry({ salary: 200000, bonusPercent: 0.1 })]]);
    const c = resolveCompensation(map, 1, 2026);
    expect(c).toMatchObject({
      salary: 200000,
      bonus: 20000,
      totalComp: 220000,
    });
  });

  it("bonusMultiplier scales the bonus", () => {
    const map = new Map([
      [1, entry({ salary: 200000, bonusPercent: 0.25, bonusMultiplier: 2 })],
    ]);
    expect(resolveCompensation(map, 1, 2026).totalComp).toBe(
      200000 + 200000 * 0.25 * 2,
    );
  });

  it("monthsInBonusYear prorates the bonus", () => {
    const map = new Map([
      [1, entry({ salary: 100000, bonusPercent: 0.1, monthsInBonusYear: 6 })],
    ]);
    expect(resolveCompensation(map, 1, 2026).bonus).toBe(5000);
  });

  it("an entry for a DIFFERENT job never applies", () => {
    const map = new Map([[11, entry({ salary: 90000 })]]);
    expect(resolveCompensation(map, 1, 2026)).toMatchObject({
      salary: 0,
      bonus: 0,
    });
  });
});
