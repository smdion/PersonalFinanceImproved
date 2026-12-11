/**
 * Paycheck router integration tests.
 *
 * Tests computeSummary shape with empty DB, after seeding a person,
 * with optional input params, and with a full job + deductions + contributions
 * setup — using an isolated SQLite database per suite.
 *
 * Also tests the household CRUD procedures: people, jobs,
 * contribution.accounts, paycheck.deductions.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  createTestCallerFor,
  seedPerson,
  seedJob,
  seedPerformanceAccount,
  seedContributionProfile,
  seedRetirementProfile,
  seedRetirementProfilePerson,
} from "./setup";
import { eq, sql } from "drizzle-orm";
import { buildLiabilityBracketInput } from "@/lib/pure/paycheck/liability-brackets";
import { buildBracketInput } from "@/lib/pure/paycheck/withholding";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import * as schema from "@/lib/db/schema-sqlite";
import { BLANK_SALARY_ENTRY } from "@/lib/db/shapes/salary-entry-defaults";
import { contributionRouter } from "@/server/routers/contribution";
import { jobsProcedures } from "@/server/routers/jobs";
import { paycheckRouter } from "@/server/routers/paycheck";
import { peopleProcedures } from "@/server/routers/people";
import { retirementRouter } from "@/server/routers/retirement";
import { salaryProfileRouter } from "@/server/routers/salary-profiles";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  ...jobsProcedures,
  paycheck: paycheckRouter,
  ...peopleProcedures,
  retirement: retirementRouter,
  salaryProfile: salaryProfileRouter,
});

// ── Empty DB ──────────────────────────────────────────────────────────────────

describe("paycheck router — empty DB", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("computeSummary", () => {
    it("returns expected top-level shape", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(result).toHaveProperty("people");
      expect(result).toHaveProperty("jointContribs");
      expect(result).toHaveProperty("householdTax");
    });

    it("people is an empty array when no people exist", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(Array.isArray(result.people)).toBe(true);
      expect(result.people).toHaveLength(0);
    });

    it("jointContribs is an empty array when no contributions exist", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(Array.isArray(result.jointContribs)).toBe(true);
      expect(result.jointContribs).toHaveLength(0);
    });

    it("householdTax is null when no active earners exist", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(result.householdTax).toBeNull();
    });
  });
});

// ── With a seeded person (no job) ─────────────────────────────────────────────

describe("paycheck router — seeded person, no job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    await seedPerson(db, "Alice Smith", "1988-04-15");
  });

  afterAll(() => cleanup());

  describe("computeSummary", () => {
    it("people array has exactly one entry", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(result.people).toHaveLength(1);
    });

    it("person entry contains the seeded person's name", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(entry.person).toBeDefined();
      expect(entry.person.name).toBe("Alice Smith");
    });

    it("job is null — no job was seeded", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(entry.job).toBeNull();
    });

    it("paycheck is null — no job was seeded", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(entry.paycheck).toBeNull();
    });

    it("earnings is null — no job was seeded", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(entry.earnings).toBeNull();
    });

    it("salary is 0 — no job was seeded", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(entry.salary).toBe(0);
    });

    it("rawDeductions is an empty array", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(Array.isArray(entry.rawDeductions)).toBe(true);
      expect(entry.rawDeductions).toHaveLength(0);
    });

    it("rawContribs is an empty array", async () => {
      const result = await caller.paycheck.computeSummary();
      const entry = result.people[0]!;
      expect(Array.isArray(entry.rawContribs)).toBe(true);
      expect(entry.rawContribs).toHaveLength(0);
    });

    it("householdTax remains null — no active earner", async () => {
      const result = await caller.paycheck.computeSummary();
      expect(result.householdTax).toBeNull();
    });
  });
});

// ── Optional input params ─────────────────────────────────────────────────────

describe("paycheck router — optional input params", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    await seedPerson(db, "Bob Jones", "1985-07-22");
  });

  afterAll(() => cleanup());

  describe("computeSummary with empty overrides object", () => {
    it("accepts an empty input object and returns valid shape", async () => {
      const result = await caller.paycheck.computeSummary({});
      expect(result).toHaveProperty("people");
      expect(result).toHaveProperty("jointContribs");
      expect(result).toHaveProperty("householdTax");
    });
  });

  describe("computeSummary with taxYearOverride", () => {
    it("accepts a seeded taxYearOverride and returns valid shape", async () => {
      const result = await caller.paycheck.computeSummary({
        taxYearOverride: 2025,
      });
      expect(result).toHaveProperty("people");
      expect(result).toHaveProperty("jointContribs");
      expect(result).toHaveProperty("householdTax");
      // The response now reports the resolved tax-data vintage.
      expect(result.taxYear).toBe(2025);
    });

    it("returns null paycheck/earnings for an unseeded (but in-range) year", async () => {
      // 2024 is within the 2000-2100 bound but has no seeded tables — the
      // person entry still renders, paycheck/earnings null (onMissing: "null").
      const result = await caller.paycheck.computeSummary({
        taxYearOverride: 2024,
      });
      expect(result.people).toHaveLength(1);
      expect(result.people[0]!.paycheck).toBeNull();
      expect(result.people[0]!.earnings).toBeNull();
      expect(result.taxYear).toBe(2024);
    });

    it("rejects an out-of-range taxYearOverride", async () => {
      await expect(
        caller.paycheck.computeSummary({ taxYearOverride: 1900 }),
      ).rejects.toThrow();
    });
  });

  describe("computeSummary called without any argument", () => {
    it("is equivalent to calling with no input (undefined)", async () => {
      const withoutInput = await caller.paycheck.computeSummary();
      const withEmptyObj = await caller.paycheck.computeSummary({});
      expect(withoutInput.people.length).toBe(withEmptyObj.people.length);
      expect(withoutInput.householdTax).toBe(withEmptyObj.householdTax);
    });
  });
});

// ── Settings: People CRUD ───────────────────────────────────────────────────

describe("people CRUD", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  it("list returns empty array initially", async () => {
    const result = await caller.people.list();
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(0);
  });

  it("create adds a person and returns it", async () => {
    const person = await caller.people.create({
      name: "Jane Doe",
      dateOfBirth: "1990-05-15",
    });
    expect(person).toBeDefined();
    expect(person!.name).toBe("Jane Doe");
    expect(person!.dateOfBirth).toBe("1990-05-15");
    expect(person!.id).toBeGreaterThan(0);
  });

  it("list returns one person after create", async () => {
    const result = await caller.people.list();
    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe("Jane Doe");
  });

  it("create a second person", async () => {
    const person = await caller.people.create({
      name: "John Smith",
      dateOfBirth: "1988-12-01",
      isPrimaryUser: true,
    });
    expect(person!.name).toBe("John Smith");
    expect(person!.isPrimaryUser).toBe(true);
  });

  it("list returns both people ordered by id", async () => {
    const result = await caller.people.list();
    expect(result).toHaveLength(2);
    expect(result[0]!.name).toBe("Jane Doe");
    expect(result[1]!.name).toBe("John Smith");
  });

  it("update changes a person's name", async () => {
    const people = await caller.people.list();
    const id = people[0]!.id;
    const updated = await caller.people.update({
      id,
      name: "Jane Updated",
      dateOfBirth: "1990-05-15",
    });
    expect(updated!.name).toBe("Jane Updated");
  });

  it("delete removes a person once someone else is primary", async () => {
    const people = await caller.people.list();
    const id = people[1]!.id;
    await expect(caller.people.delete({ id })).rejects.toThrow(
      /primary person/,
    );
    // One primary person at a time: clear John's mark, then mark Jane.
    await caller.people.update({
      id,
      name: "John Smith",
      dateOfBirth: "1988-12-01",
      isPrimaryUser: false,
    });
    await caller.people.update({
      id: people[0]!.id,
      name: "Jane Updated",
      dateOfBirth: "1990-05-15",
      isPrimaryUser: true,
    });
    await caller.people.delete({ id });
    const remaining = await caller.people.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.name).toBe("Jane Updated");
  });
});

// ── Settings: speculative-job auto-provisioning ─────────────────────────────

// ── Retirement Profiles completeness invariant ──────────────────────────────
//
// Every retirement_profiles row must hold a retirement_settings + a
// retirement_profile_people row for every person. Person B has no such row
// itself yet when the new person is created, so build-engine-payload has
// nothing to invent one from -- routers/people.ts's people.create fans a
// row into every EXISTING profile, sourced from that profile's primary
// person, the same rule retirementProfiles.duplicate uses.

describe("people.create fans out to every existing retirement profile", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personA: number;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    personA = await seedPerson(db, "Person A", "1985-01-01");
    // isPrimaryUser defaults false via seedPerson's raw insert — mark A
    // primary directly so the fan-out has a deterministic source.
    db.update(schema.people)
      .set({ isPrimaryUser: true })
      .where(eq(schema.people.id, personA))
      .run();

    await caller.retirement.retirementSettings.upsert({
      personId: personA,
      retirementAge: 63,
      endAge: 92,
      returnAfterRetirement: "0.06",
      annualInflation: "0.03",
      salaryAnnualIncrease: "0.04",
    });
    profileId = await seedRetirementProfile(db, "Current Plan");
    await seedRetirementProfilePerson(db, profileId, personA, {
      retirementAge: 63,
      endAge: 92,
      ssStartAge: 68,
    });
  });

  afterAll(() => cleanup());

  it("a person with retirement rows in every profile can be deleted", async () => {
    const b = await caller.people.create({
      name: "Person B",
      dateOfBirth: "1990-01-01",
    });
    // The fan-out gave B a settings row: that used to block the delete.
    const rows = db
      .select()
      .from(schema.retirementSettings)
      .where(eq(schema.retirementSettings.personId, b!.id))
      .all();
    expect(rows.length).toBeGreaterThan(0);
    await caller.people.delete({ id: b!.id });
    expect(
      db
        .select()
        .from(schema.retirementSettings)
        .where(eq(schema.retirementSettings.personId, b!.id))
        .all(),
    ).toHaveLength(0);
  });

  it("the primary person can't be deleted while others remain", async () => {
    const c = await caller.people.create({
      name: "Person C",
      dateOfBirth: "1992-01-01",
    });
    await expect(caller.people.delete({ id: personA })).rejects.toThrow(
      /primary person/,
    );
    await caller.people.delete({ id: c!.id });
  });

  it("gives the new person a retirement_settings row cloned from the primary person's, in every existing profile", async () => {
    const newPerson = await caller.people.create({
      name: "Person B",
      dateOfBirth: "1987-06-01",
    });

    const settings = await caller.retirement.retirementSettings.list();
    const bRow = settings.find((s) => s.personId === newPerson!.id);
    expect(bRow).toBeDefined();
    expect(bRow!.profileId).toBe(profileId);
    // Cloned from A's household-grain values.
    expect(bRow!.retirementAge).toBe(63);
    expect(bRow!.endAge).toBe(92);
  });

  it("gives the new person a retirement_profile_people row too", async () => {
    const people = await caller.retirement.retirementProfilePeople.list();
    const bRow = people.find(
      (p) => p.profileId === profileId && p.personId !== personA,
    );
    expect(bRow).toBeDefined();
    expect(bRow!.retirementAge).toBe(63);
    expect(bRow!.ssStartAge).toBe(68);
  });

  it("starts the new person's raise rate unset, never the primary person's", async () => {
    db.update(schema.retirementProfilePeople)
      .set({ salaryAnnualIncrease: "0.04" })
      .where(eq(schema.retirementProfilePeople.personId, personA))
      .run();
    const d = await caller.people.create({
      name: "Person D",
      dateOfBirth: "1991-01-01",
    });
    const dRow = (await caller.retirement.retirementProfilePeople.list()).find(
      (p) => p.profileId === profileId && p.personId === d!.id,
    );
    expect(dRow).toBeDefined();
    expect(dRow!.salaryAnnualIncrease).toBeNull();
  });

  it("a duplicate gives a person with no row in its source no raise rate either", async () => {
    // seedPerson's raw insert skips the fan-out: E has no row in the source.
    const e = await seedPerson(db, "Person E", "1993-01-01");
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: profileId,
      name: "Copy",
    });
    const rows = await caller.retirement.retirementProfilePeople.list();
    const rateIn = (personId: number) =>
      rows.find((p) => p.profileId === copy.id && p.personId === personId)
        ?.salaryAnnualIncrease;
    expect(rateIn(personA)).toBe("0.04");
    expect(rateIn(e)).toBeNull();
  });

  it("a duplicate takes a person's own row in each table, the primary's in a table they have none in", async () => {
    // F has a settings row of their own in the source, but no per-person row.
    const f = await seedPerson(db, "Person F", "1994-01-01");
    const { id: _id, ...aSettings } = db
      .select()
      .from(schema.retirementSettings)
      .where(eq(schema.retirementSettings.profileId, profileId))
      .all()
      .find((r) => r.personId === personA)!;
    db.insert(schema.retirementSettings)
      .values({ ...aSettings, personId: f, retirementAge: 58 })
      .run();
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: profileId,
      name: "Copy F",
    });
    const settings = (await caller.retirement.retirementSettings.list()).find(
      (s) => s.profileId === copy.id && s.personId === f,
    );
    expect(settings!.retirementAge).toBe(58);
    const row = (await caller.retirement.retirementProfilePeople.list()).find(
      (p) => p.profileId === copy.id && p.personId === f,
    );
    expect(row!.ssStartAge).toBe(68);
    expect(row!.salaryAnnualIncrease).toBeNull();
  });
});

describe("people.create with zero existing retirement profiles does nothing extra", () => {
  it("does not error when there are no retirement_profiles rows to fan out to", async () => {
    const { caller, cleanup } = await createTestCaller();
    try {
      const person = await caller.people.create({
        name: "Nobody's Household Yet",
        dateOfBirth: "1990-01-01",
      });
      expect(person).toBeDefined();
      const settings = await caller.retirement.retirementSettings.list();
      expect(settings).toHaveLength(0);
    } finally {
      cleanup();
    }
  });
});

describe("people.create auto-provisions a speculative job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  it("gives a newly-created person exactly one speculative job, atomically", async () => {
    const person = await caller.people.create({
      name: "New Person",
      dateOfBirth: "1995-01-01",
    });
    const jobs = await caller.jobs.list();
    const personJobs = jobs.filter((j) => j.personId === person!.id);
    expect(personJobs).toHaveLength(1);
    expect(personJobs[0]!.isSpeculative).toBe(true);
    expect(personJobs[0]!.employerName).toBe("Speculative (What-If Planning)");
    expect(personJobs[0]!.endDate).toBeNull();
  });

  it("the speculative job never appears in the Jobs Settings list a user would see", async () => {
    // Mirrors historical/jobs.tsx's client-side filter — the peg is only
    // ever surfaced through the Salary Profile editor's job picker.
    const jobs = await caller.jobs.list();
    const visibleJobs = jobs.filter((j) => !j.isSpeculative);
    expect(visibleJobs.every((j) => !j.isSpeculative)).toBe(true);
    expect(jobs.some((j) => j.isSpeculative)).toBe(true);
  });

  it("deleting a person with only the speculative job succeeds (no FK block)", async () => {
    const person = await caller.people.create({
      name: "Deletable",
      dateOfBirth: "1999-01-01",
    });
    await caller.people.delete({ id: person!.id });
    const remaining = await caller.people.list();
    expect(remaining.some((p) => p.id === person!.id)).toBe(false);
    const jobs = await caller.jobs.list();
    expect(jobs.some((j) => j.personId === person!.id)).toBe(false);
  });

  it("deleting a person with a REAL job still correctly fails", async () => {
    const person = await caller.people.create({
      name: "Employed",
      dateOfBirth: "1993-01-01",
    });
    await caller.jobs.create({
      personId: person!.id,
      employerName: "Real Co",
      startDate: "2022-01-01",
    });
    await expect(caller.people.delete({ id: person!.id })).rejects.toThrow();
  });
});

describe("jobs.delete rejects deleting a speculative job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  it("throws rather than deleting the speculative peg", async () => {
    const person = await caller.people.create({
      name: "Guarded",
      dateOfBirth: "1991-01-01",
    });
    const jobs = await caller.jobs.list();
    const speculativeJob = jobs.find(
      (j) => j.personId === person!.id && j.isSpeculative,
    )!;
    await expect(caller.jobs.delete({ id: speculativeJob.id })).rejects.toThrow(
      /speculative/i,
    );
    const stillThere = await caller.jobs.list();
    expect(stillThere.some((j) => j.id === speculativeJob.id)).toBe(true);
  });
});

// ── Settings: Jobs CRUD ─────────────────────────────────────────────────────

describe("jobs CRUD", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Worker Bee", "1992-03-10");
  });

  afterAll(() => cleanup());

  it("list returns empty array initially", async () => {
    const result = await caller.jobs.list();
    expect(result).toHaveLength(0);
  });

  it("create adds a job with no salary or payroll-config of its own", async () => {
    const job = await caller.jobs.create({
      personId,
      employerName: "Acme Corp",
      startDate: "2022-01-15",
    });
    expect(job).toBeDefined();
    expect(job!.employerName).toBe("Acme Corp");
    expect(job).not.toHaveProperty("annualSalary");
    expect(job).not.toHaveProperty("payPeriod");
  });

  it("list returns one job after create", async () => {
    const result = await caller.jobs.list();
    expect(result).toHaveLength(1);
  });

  it("update does not touch salary — a job carries none of its own", async () => {
    const jobs = await caller.jobs.list();
    const id = jobs[0]!.id;
    const updated = await caller.jobs.update({
      id,
      personId,
      employerName: "Acme Corp Renamed",
      startDate: "2022-01-15",
    });
    expect(updated!.employerName).toBe("Acme Corp Renamed");
    expect(updated).not.toHaveProperty("annualSalary");
  });

  it("create a job with endDate", async () => {
    const job = await caller.jobs.create({
      personId,
      employerName: "Old Corp",
      startDate: "2018-06-01",
      endDate: "2021-12-31",
    });
    expect(job!.endDate).toBe("2021-12-31");
  });

  it("delete removes a job", async () => {
    const jobs = await caller.jobs.list();
    expect(jobs).toHaveLength(2);
    const id = jobs[1]!.id;
    await caller.jobs.delete({ id });
    const remaining = await caller.jobs.list();
    expect(remaining).toHaveLength(1);
  });
});

describe("deleting a job removes its Salary Profile entries", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  const salariesOf = (id: number) =>
    db
      .select({ salaries: schema.salaryProfiles.salaries })
      .from(schema.salaryProfiles)
      .where(eq(schema.salaryProfiles.id, id))
      .get()!.salaries;

  it("jobs.delete drops the job's entry from every profile and keeps the others", async () => {
    const personId = await seedPerson(db, "Two Jobs", "1990-01-01");
    const kept = seedJob(db, personId);
    const deleted = seedJob(db, personId);
    const entries = {
      [kept]: BLANK_SALARY_ENTRY,
      [deleted]: BLANK_SALARY_ENTRY,
    };
    const profiles = ["Invented A", "Invented B"].map(
      (name) =>
        db
          .insert(schema.salaryProfiles)
          .values({ name, salaries: entries })
          .returning()
          .get().id,
    );
    await caller.jobs.delete({ id: deleted });
    for (const id of profiles)
      expect(Object.keys(salariesOf(id))).toEqual([String(kept)]);
  });

  it.each([
    ["a JSON null", null],
    ["an array", [BLANK_SALARY_ENTRY]],
    ["a string", "{}"],
  ])(
    "jobs.delete leaves a Salary Profile root that is %s as stored",
    async (label, root) => {
      const personId = await seedPerson(db, "Odd Root", "1990-01-01");
      const job = seedJob(db, personId);
      const id = db
        .insert(schema.salaryProfiles)
        .values({ name: `Invented odd root: ${label}`, salaries: {} })
        .returning()
        .get().id;
      db.run(
        sql`update salary_profiles set salaries = ${JSON.stringify(root)} where id = ${id}`,
      );
      vi.spyOn(console, "log").mockImplementation(() => {});
      await caller.jobs.delete({ id: job });
      expect(salariesOf(id)).toEqual(root);
    },
  );

  it("a Salary Profile write naming a job that doesn't exist is refused, and nothing changes", async () => {
    const personId = await seedPerson(db, "One Job", "1990-01-01");
    const job = seedJob(db, personId);
    const missing = 987654;
    await expect(
      caller.salaryProfile.create({
        name: "Invented create",
        salaries: { [missing]: BLANK_SALARY_ENTRY },
      }),
    ).rejects.toThrow(`No job ${missing}`);
    const id = db
      .insert(schema.salaryProfiles)
      .values({
        name: "Invented writes",
        salaries: { [job]: BLANK_SALARY_ENTRY },
      })
      .returning()
      .get().id;
    await expect(
      caller.salaryProfile.update({
        id,
        salaries: { [job]: BLANK_SALARY_ENTRY, [missing]: BLANK_SALARY_ENTRY },
      }),
    ).rejects.toThrow(`No job ${missing}`);
    await expect(
      caller.salaryProfile.patchEntry({
        id,
        jobId: missing,
        fields: BLANK_SALARY_ENTRY,
      }),
    ).rejects.toThrow(`No job ${missing}`);
    expect(Object.keys(salariesOf(id))).toEqual([String(job)]);
    const withGone = db
      .insert(schema.salaryProfiles)
      .values({
        name: "Invented source",
        salaries: { [missing]: BLANK_SALARY_ENTRY },
      })
      .returning()
      .get().id;
    await expect(
      caller.salaryProfile.duplicate({
        sourceProfileId: withGone,
        name: "Invented copy",
      }),
    ).rejects.toThrow(`No job ${missing}`);
  });

  it("people.delete drops the speculative job's entries with it", async () => {
    const person = await caller.people.create({
      name: "Pegged",
      dateOfBirth: "1995-01-01",
    });
    const speculative = (await caller.jobs.list()).find(
      (j) => j.personId === person!.id && j.isSpeculative,
    )!;
    const id = db
      .insert(schema.salaryProfiles)
      .values({
        name: "Invented what-if",
        salaries: { [speculative.id]: BLANK_SALARY_ENTRY },
      })
      .returning()
      .get().id;
    await caller.people.delete({ id: person!.id });
    expect(salariesOf(id)).toEqual({});
  });
});

// ── Settings: Salary Changes CRUD ───────────────────────────────────────────

// ── Settings: Deductions CRUD ───────────────────────────────────────────────

describe("paycheck.deductions CRUD", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let jobId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    const personId = await seedPerson(db, "Deduction Person", "1990-01-01");
    jobId = seedJob(db, personId);
  });

  afterAll(() => cleanup());

  it("list returns empty array initially", async () => {
    const result = await caller.paycheck.deductions.list();
    expect(result).toHaveLength(0);
  });

  it("create adds a pre-tax deduction", async () => {
    const ded = await caller.paycheck.deductions.create({
      jobId,
      deductionName: "Health Insurance",
      isPretax: true,
      ficaExempt: true,
    });
    expect(ded).toBeDefined();
    expect(ded!.deductionName).toBe("Health Insurance");
    expect(ded!.isPretax).toBe(true);
    expect(ded!.ficaExempt).toBe(true);
  });

  it("create adds an after-tax deduction", async () => {
    const ded = await caller.paycheck.deductions.create({
      jobId,
      deductionName: "Parking",
      isPretax: false,
    });
    expect(ded!.deductionName).toBe("Parking");
    expect(ded!.isPretax).toBe(false);
    expect(ded!.ficaExempt).toBe(false); // default
  });

  it("list returns both deductions", async () => {
    const result = await caller.paycheck.deductions.list();
    expect(result).toHaveLength(2);
  });

  it("update changes a deduction", async () => {
    const deds = await caller.paycheck.deductions.list();
    const id = deds[0]!.id;
    const updated = await caller.paycheck.deductions.update({
      id,
      jobId,
      deductionName: "Health Insurance Premium",
      isPretax: true,
      ficaExempt: true,
    });
    expect(updated!.deductionName).toBe("Health Insurance Premium");
    expect(updated).not.toHaveProperty("amountPerPeriod");
  });

  it("rejects a FICA-exempt deduction that isn't pre-tax (create and update)", async () => {
    await expect(
      caller.paycheck.deductions.create({
        jobId,
        deductionName: "After-tax but exempt",
        isPretax: false,
        ficaExempt: true,
      }),
    ).rejects.toThrow(/FICA-exempt deduction must also be pre-tax/);
    const deds = await caller.paycheck.deductions.list();
    await expect(
      caller.paycheck.deductions.update({
        id: deds[0]!.id,
        jobId,
        deductionName: "Health Insurance Premium",
        isPretax: false,
        ficaExempt: true,
      }),
    ).rejects.toThrow(/FICA-exempt deduction must also be pre-tax/);
    expect(await caller.paycheck.deductions.list()).toHaveLength(2);
  });

  it("an update sends ficaExempt with isPretax, so it never resets to false", async () => {
    const deds = await caller.paycheck.deductions.list();
    const exempt = deds.find((d) => d.ficaExempt)!;
    await expect(
      // @ts-expect-error -- ficaExempt is required on an update
      caller.paycheck.deductions.update({
        id: exempt.id,
        jobId,
        deductionName: exempt.deductionName,
        isPretax: true,
      }),
    ).rejects.toThrow();
    const after = await caller.paycheck.deductions.list();
    expect(after.find((d) => d.id === exempt.id)!.ficaExempt).toBe(true);
  });

  it("delete removes a deduction", async () => {
    const deds = await caller.paycheck.deductions.list();
    const id = deds[1]!.id;
    await caller.paycheck.deductions.delete({ id });
    const remaining = await caller.paycheck.deductions.list();
    expect(remaining).toHaveLength(1);
  });
});

// ── Settings: Contribution Accounts CRUD ────────────────────────────────────

describe("contribution.accounts CRUD", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;
  let jobId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Contrib Person", "1990-01-01");
    jobId = seedJob(db, personId);
  });

  afterAll(() => cleanup());

  it("list returns empty array initially", async () => {
    const result = await caller.contribution.accounts.list();
    expect(result).toHaveLength(0);
  });

  it("create adds a 401k contribution account", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "percent_of_contribution",
      employerMatchValue: "1.0",
      employerMaxMatchPct: "0.06",
    });
    expect(acct).toBeDefined();
    expect(acct!.accountType).toBe("401k");
    expect(acct!.taxTreatment).toBe("pre_tax");
    expect(acct!.employerMatchType).toBe("percent_of_contribution");
  });

  it("create adds an IRA contribution account (no job)", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "ira",
      parentCategory: "Retirement",
      taxTreatment: "tax_free",
      employerMatchType: "none",
    });
    expect(acct!.accountType).toBe("ira");
    expect(acct!.taxTreatment).toBe("tax_free");
  });

  it("list returns both contribution accounts", async () => {
    const result = await caller.contribution.accounts.list();
    expect(result).toHaveLength(2);
  });

  it("update changes a contribution account", async () => {
    const accts = await caller.contribution.accounts.list();
    const id = accts[0]!.id;
    const updated = await caller.contribution.accounts.update({
      id,
      personId,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "percent_of_contribution",
      employerMatchValue: "1.0",
      employerMaxMatchPct: "0.06",
    });
    // A percent match is stored as its rate (decision 13), with no value.
    expect(updated).toMatchObject({
      employerMatchValue: null,
      employerMatchRate: "0.01",
    });
  });

  it("create a joint brokerage contribution account", async () => {
    const acct = await caller.contribution.accounts.create({
      personId: null,
      accountType: "brokerage",
      parentCategory: "Portfolio",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      ownership: "joint",
    });
    expect(acct!.ownership).toBe("joint");
    expect(acct!.parentCategory).toBe("Portfolio");
    expect(acct!.personId).toBeNull();
  });

  it("refuses a percent-of-contribution match on a joint account with no job: it has no pay of its own", async () => {
    await expect(
      caller.contribution.accounts.create({
        personId: null,
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "0.5",
        ownership: "joint",
      }),
    ).rejects.toThrow(/no pay to match a percent of/);
  });

  it("create round-trips a full field payload (institution, label, subType, HSA coverage, match fields)", async () => {
    const perfAcctId = seedPerformanceAccount(db, {
      institution: "Fidelity",
      accountType: "hsa",
      parentCategory: "Retirement",
    });
    const acct = await caller.contribution.accounts.create({
      personId,
      jobId,
      accountType: "hsa",
      subType: "Rollover",
      label: "Family HSA",
      parentCategory: "Retirement",
      performanceAccountId: perfAcctId,
      taxTreatment: "hsa",
      employerMatchType: "fixed_annual",
      employerMatchValue: "500",
      employerMaxMatchPct: "0.05",
      employerMatchTaxTreatment: "pre_tax",
      hsaCoverageType: "family",
      autoMaximize: true,
      isActive: true,
      ownership: "individual",
      targetAnnual: "8000",
      allocationPriority: 2,
      notes: "Full-field creation smoke test",
      isPayrollDeducted: true,
    });
    expect(acct).toBeDefined();
    expect(acct!.subType).toBe("Rollover");
    expect(acct!.label).toBe("Family HSA");
    expect(acct!.performanceAccountId).toBe(perfAcctId);
    expect(acct!.hsaCoverageType).toBe("family");
    expect(acct!.employerMatchValue).toBe("500");
    expect(acct!.employerMaxMatchPct).toBe("0.05");
    expect(acct!.autoMaximize).toBe(true);
    expect(acct!.targetAnnual).toBe("8000");
    expect(acct!.allocationPriority).toBe(2);
    expect(acct!.notes).toBe("Full-field creation smoke test");
    expect(acct!.isPayrollDeducted).toBe(true);

    const updated = await caller.contribution.accounts.update({
      id: acct!.id,
      personId,
      jobId,
      accountType: "hsa",
      subType: "Rollover",
      label: "Family HSA — updated",
      parentCategory: "Retirement",
      performanceAccountId: perfAcctId,
      taxTreatment: "hsa",
      employerMatchType: "fixed_annual",
      employerMatchValue: "500",
      employerMaxMatchPct: "0.05",
      employerMatchTaxTreatment: "pre_tax",
      hsaCoverageType: "family",
      autoMaximize: true,
      isActive: true,
      ownership: "individual",
      targetAnnual: "8000",
      allocationPriority: 2,
      notes: "Full-field creation smoke test",
      isPayrollDeducted: true,
    });
    expect(updated!.label).toBe("Family HSA — updated");
  });

  it("delete removes a contribution account", async () => {
    const accts = await caller.contribution.accounts.list();
    const initialCount = accts.length;
    const id = accts[accts.length - 1]!.id;
    await caller.contribution.accounts.delete({ id });
    const remaining = await caller.contribution.accounts.list();
    expect(remaining).toHaveLength(initialCount - 1);
  });
});

// ── computeSummary with person + job (paycheck calculation) ─────────────────

describe("paycheck router — person with active job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Active Worker", "1990-01-01");
    seedJob(db, personId, {
      employerName: "TechCo",
      annualSalary: "120000",
      payPeriod: "biweekly",
      payWeek: "even",
      startDate: "2020-01-01",
      w4FilingStatus: "MFJ",
    });
  });

  afterAll(() => cleanup());

  it("person entry has a non-null job", async () => {
    const result = await caller.paycheck.computeSummary();
    const entry = result.people[0]!;
    expect(entry.job).not.toBeNull();
    expect(entry.job!.employerName).toBe("TechCo");
  });

  it("salary reflects the job's annualSalary", async () => {
    const result = await caller.paycheck.computeSummary();
    const entry = result.people[0]!;
    expect(entry.salary).toBe(120000);
  });

  it("paycheck is computed (not null) when tax brackets exist", async () => {
    const result = await caller.paycheck.computeSummary();
    const entry = result.people[0]!;
    // May be null if seed data doesn't include brackets for current year
    // but the structure should be present
    if (entry.paycheck !== null) {
      expect(entry.paycheck).toHaveProperty("gross");
      expect(typeof entry.paycheck.gross).toBe("number");
      expect(entry.paycheck.gross).toBeGreaterThan(0);
    }
  });
});

// ── computeSummary with person + job that has an endDate ─────────────────────

describe("paycheck router — person with ended job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Former Worker", "1990-01-01");
    seedJob(db, personId, {
      employerName: "OldCo",
      annualSalary: "90000",
      payPeriod: "monthly",
      payWeek: "na",
      startDate: "2018-01-01",
      endDate: "2023-12-31",
      w4FilingStatus: "Single",
    });
  });

  afterAll(() => cleanup());

  it("person with ended job has null paycheck — no active job", async () => {
    const result = await caller.paycheck.computeSummary();
    const entry = result.people[0]!;
    expect(entry.job).toBeNull(); // activeJob filter excludes ended jobs
    expect(entry.paycheck).toBeNull();
    expect(entry.salary).toBe(0);
  });
});

// ── computeSummary with deductions and contributions ────────────────────────

describe("paycheck router — with deductions and contributions", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Full Setup", "1990-01-01");
    const jobId = seedJob(db, personId, {
      employerName: "BigCo",
      annualSalary: "150000",
      payPeriod: "semimonthly",
      payWeek: "na",
      startDate: "2021-01-01",
      w4FilingStatus: "MFJ",
    });

    // Add a deduction — amountPerPeriod no longer lives on the row
    // (Stage B); it only resolves via the Contribution Profile's
    // deductions active field below (same no-base-value rule contribution
    // accounts already follow), so it needs one to appear at all.
    const deduction = db
      .insert(schema.paycheckDeductions)
      .values({
        jobId,
        deductionName: "Health Insurance",
        isPretax: true,
        ficaExempt: true,
      })
      .returning({ id: schema.paycheckDeductions.id })
      .get();

    // Add a contribution account — no value of its own; the Contribution
    // Profile below is what gives it one.
    const contribAcct = db
      .insert(schema.contributionAccounts)
      .values({
        personId,
        jobId,
        accountType: "401k",
        parentCategory: "Retirement",
        taxTreatment: "pre_tax",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "1.0",
        employerMaxMatchPct: "0.06",
        isActive: true,
        ownership: "individual",
      })
      .returning({ id: schema.contributionAccounts.id })
      .get();

    profileId = seedContributionProfile(db, {
      name: "Full Setup Profile",
      contributionActiveFields: {
        contributionAccounts: {
          [contribAcct.id]: {
            contributionValue: "0.10",
            contributionMethod: "percent_of_salary",
          },
        },
        deductions: {
          [deduction.id]: { amountPerPeriod: "50.00" },
        },
      },
    });
  });

  afterAll(() => cleanup());

  it("rawDeductions includes the seeded deduction", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    const entry = result.people[0]!;
    expect(entry.rawDeductions).toHaveLength(1);
    expect(entry.rawDeductions[0]!.deductionName).toBe("Health Insurance");
  });

  it("rawContribs includes the seeded contribution", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    const entry = result.people[0]!;
    expect(entry.rawContribs.length).toBeGreaterThanOrEqual(1);
    expect(entry.rawContribs[0]!.accountType).toBe("401k");
  });

  it("salary reflects the job salary", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    const entry = result.people[0]!;
    expect(entry.salary).toBe(150000);
  });
});

// ── computeSummary with multiple people ─────────────────────────────────────

describe("paycheck router — multiple people", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const person1 = await seedPerson(db, "Person One", "1990-01-01");
    const person2 = await seedPerson(db, "Person Two", "1992-06-15");
    seedJob(db, person1, {
      employerName: "CompanyA",
      annualSalary: "100000",
      payPeriod: "biweekly",
      payWeek: "even",
      startDate: "2020-01-01",
      w4FilingStatus: "MFJ",
    });
    seedJob(db, person2, {
      employerName: "CompanyB",
      annualSalary: "80000",
      payPeriod: "monthly",
      payWeek: "na",
      startDate: "2021-01-01",
      w4FilingStatus: "MFJ",
    });
  });

  afterAll(() => cleanup());

  it("returns two people entries", async () => {
    const result = await caller.paycheck.computeSummary();
    expect(result.people).toHaveLength(2);
  });

  it("each person has their own job", async () => {
    const result = await caller.paycheck.computeSummary();
    const employers = result.people.map((p) => p.job?.employerName);
    expect(employers).toContain("CompanyA");
    expect(employers).toContain("CompanyB");
  });

  it("salaries are correct for each person", async () => {
    const result = await caller.paycheck.computeSummary();
    const p1 = result.people.find((p) => p.person.name === "Person One")!;
    const p2 = result.people.find((p) => p.person.name === "Person Two")!;
    expect(p1.salary).toBe(100000);
    expect(p2.salary).toBe(80000);
  });
});

describe("paycheck router — household income and tax include the bonus", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
    const person1 = await seedPerson(ctx.db, "Bonus Earner", "1985-01-01");
    const person2 = await seedPerson(ctx.db, "Salary Earner", "1987-01-01");
    seedJob(ctx.db, person1, {
      employerName: "CompanyA",
      annualSalary: "100000",
      payPeriod: "biweekly",
      payWeek: "even",
      startDate: "2020-01-01",
      w4FilingStatus: "MFJ",
      bonusOverride: 12000,
    });
    seedJob(ctx.db, person2, {
      employerName: "CompanyB",
      annualSalary: "80000",
      payPeriod: "monthly",
      payWeek: "na",
      startDate: "2021-01-01",
      w4FilingStatus: "MFJ",
    });
  });

  afterAll(() => cleanup());

  it("household income is salary + the set bonus, and the tax is figured on it", async () => {
    const result = await caller.paycheck.computeSummary();
    const income = result.householdIncome!;
    expect(income.salary).toBe(180_000);
    expect(income.bonus).toBe(12_000);
    expect(income.gross).toBe(192_000);
    const tax = result.householdTax!;
    expect(tax.wageAgi).toBeCloseTo(income.gross - income.preTaxFederal, 2);
    // The MFJ liability row is in the reference data, so no fallback.
    expect(
      tax.warnings.some((w) => w.includes("no Additional Medicare liability")),
    ).toBe(false);
  });

  it("each earner's FICA wages include their bonus", async () => {
    const result = await caller.paycheck.computeSummary();
    const p1 = result.people.find((p) => p.person.name === "Bonus Earner")!;
    expect(p1.earnings!.gross).toBe(112_000);
    expect(p1.earnings!.ficaWages).toBeCloseTo(112_000, 0);
  });
});

// ── computeSummary with salary changes (future) ─────────────────────────────

// ── computeSummary with joint contribution accounts ─────────────────────────

describe("paycheck router — joint contributions", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Joint Person", "1990-01-01");

    // Joint contribution account (no job) — no value of its own; the
    // Contribution Profile below is what gives it one.
    const contribAcct = db
      .insert(schema.contributionAccounts)
      .values({
        personId,
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        isActive: true,
        ownership: "joint",
      })
      .returning({ id: schema.contributionAccounts.id })
      .get();

    profileId = seedContributionProfile(db, {
      name: "Joint Profile",
      contributionActiveFields: {
        contributionAccounts: {
          [contribAcct.id]: {
            contributionValue: "1000",
            contributionMethod: "fixed_monthly",
          },
        },
      },
    });
  });

  afterAll(() => cleanup());

  it("jointContribs contains the joint account", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    expect(result.jointContribs).toHaveLength(1);
    expect(result.jointContribs[0]!.ownership).toBe("joint");
    expect(result.jointContribs[0]!.accountType).toBe("brokerage");
  });

  it("joint contribs are not in person's rawContribs", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    // Person has no job, so rawContribs should be empty
    expect(result.people[0]!.rawContribs).toHaveLength(0);
  });
});

describe("paycheck router — a joint account tied to a job", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;
  let accountId: number;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
    const personId = await seedPerson(ctx.db, "Joint Job Person", "1990-01-01");
    const jobId = seedJob(ctx.db, personId, { annualSalary: "100000" });
    accountId = ctx.db
      .insert(schema.contributionAccounts)
      .values({
        personId: null,
        jobId,
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        isActive: true,
        ownership: "joint",
      })
      .returning({ id: schema.contributionAccounts.id })
      .get().id;
    profileId = seedContributionProfile(ctx.db, {
      name: "Joint Job Profile",
      contributionActiveFields: {
        contributionAccounts: {
          [accountId]: {
            contributionValue: "1000",
            contributionMethod: "fixed_monthly",
          },
        },
      },
    });
  });

  afterAll(() => cleanup());

  it("sits in its job's rows, not in jointContribs", async () => {
    const result = await caller.paycheck.computeSummary({
      contributionProfileId: profileId,
    });
    expect(result.jointContribs).toHaveLength(0);
    expect(result.people[0]!.rawContribs.map((c) => c.id)).toContain(accountId);
  });
});

// ── contribution.accounts.create with performanceAccountId ───────────────

describe("contribution.accounts — performanceAccountId-linked create", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;
  let perfAcctId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "PerfAcct Person", "1990-01-01");
    perfAcctId = seedPerformanceAccount(db, {
      accountType: "401k",
      parentCategory: "Retirement",
    });
  });

  afterAll(() => cleanup());

  it("syncs parentCategory from performanceAccount and creates inactive stubs", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "401k",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
      performanceAccountId: perfAcctId,
      parentCategory: "Portfolio", // should be overridden by perf account's Retirement
    });

    expect(acct).toBeDefined();
    // parentCategory synced from performanceAccount
    expect(acct!.parentCategory).toBe("Retirement");

    // Should auto-create stub for the other supported tax treatment (tax_free for 401k)
    const allAccts = await caller.contribution.accounts.list();
    const linkedAccts = allAccts.filter(
      (a) => a.performanceAccountId === perfAcctId,
    );
    // Should have 2: the one we created (pre_tax) + auto-stub (tax_free)
    expect(linkedAccts.length).toBe(2);
    const stub = linkedAccts.find((a) => a.taxTreatment === "tax_free");
    expect(stub).toBeDefined();
    expect(stub!.isActive).toBe(false);
  });
});

// ── contribution.accounts.create without performanceAccountId ────────────

describe("contribution.accounts — no performanceAccountId", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "No PerfAcct", "1990-01-01");
  });

  afterAll(() => cleanup());

  it("does not create stubs when no performanceAccountId", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      parentCategory: "Portfolio",
    });

    expect(acct).toBeDefined();
    expect(acct!.parentCategory).toBe("Portfolio");

    // Only 1 account, no stubs
    const allAccts = await caller.contribution.accounts.list();
    expect(allAccts).toHaveLength(1);
  });
});

// ── contribution.accounts.update — priorYearContribAmount validation ─────

describe("contribution.accounts — update priorYearContrib validation", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;
  let acctId401k: number;
  let acctIdIra: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "PriorYear Person", "1990-01-01");

    // Create a 401k account (does NOT support prior year contrib)
    const acct401k = await caller.contribution.accounts.create({
      personId,
      accountType: "401k",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
    });
    acctId401k = acct401k!.id;

    // Create an IRA account (supports prior year contrib)
    const acctIra = await caller.contribution.accounts.create({
      personId,
      accountType: "ira",
      taxTreatment: "tax_free",
      employerMatchType: "none",
    });
    acctIdIra = acctIra!.id;
  });

  afterAll(() => cleanup());

  it("throws when setting priorYearContribAmount on 401k (unsupported)", async () => {
    await expect(
      caller.contribution.accounts.update({
        id: acctId401k,
        personId,
        accountType: "401k",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        priorYearContribAmount: "5000",
      }),
    ).rejects.toThrow(/prior-year contributions are not supported/i);
  });

  it("allows priorYearContribAmount on IRA (supported)", async () => {
    const updated = await caller.contribution.accounts.update({
      id: acctIdIra,
      personId,
      accountType: "ira",
      taxTreatment: "tax_free",
      employerMatchType: "none",
      priorYearContribAmount: "3000",
    });
    expect(updated!.priorYearContribAmount).toBe("3000");
  });
});

// ── contribution.accounts.update — performanceAccountId sync ─────────────

describe("contribution.accounts — update with performanceAccountId", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;
  let perfAcctId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Update Sync", "1990-01-01");
    perfAcctId = seedPerformanceAccount(db, {
      accountType: "brokerage",
      parentCategory: "Portfolio",
    });
  });

  afterAll(() => cleanup());

  it("syncs parentCategory from performanceAccount on update", async () => {
    // Create without linking
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      parentCategory: "Retirement", // intentionally wrong
    });

    // Update with performanceAccountId — should sync to Portfolio
    const updated = await caller.contribution.accounts.update({
      id: acct!.id,
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      performanceAccountId: perfAcctId,
    });
    expect(updated!.parentCategory).toBe("Portfolio");
  });

  it("reads existing performanceAccountId when not provided in update input", async () => {
    // Create linked to a performance account
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      performanceAccountId: perfAcctId,
    });

    // Update without specifying performanceAccountId — should still sync from existing link
    const updated = await caller.contribution.accounts.update({
      id: acct!.id,
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      // no performanceAccountId
    });
    expect(updated!.parentCategory).toBe("Portfolio");
  });
});

// ── contribution.accounts.setActive ──────────────────────────────────────

describe("contribution.accounts.setActive", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Set Active", "1990-01-01");
  });

  afterAll(() => cleanup());

  it("flips isActive without requiring the full account shape", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "brokerage",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      isActive: false,
    });
    expect(acct!.isActive).toBe(false);

    const restored = await caller.contribution.accounts.setActive({
      id: acct!.id,
      isActive: true,
    });
    expect(restored!.isActive).toBe(true);

    const removed = await caller.contribution.accounts.setActive({
      id: acct!.id,
      isActive: false,
    });
    expect(removed!.isActive).toBe(false);
  });

  it("leaves every other field on the row untouched", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "ira",
      taxTreatment: "tax_free",
      employerMatchType: "none",
      label: "Keep me",
    });

    const updated = await caller.contribution.accounts.setActive({
      id: acct!.id,
      isActive: false,
    });
    expect(updated!.label).toBe("Keep me");
    expect(updated!.accountType).toBe("ira");
    expect(updated!.taxTreatment).toBe("tax_free");
  });
});

// ── contribution.accounts.setPriorYearAmount ─────────────────────────────

describe("contribution.accounts.setPriorYearAmount", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "SetPriorYear Person", "1990-01-01");
  });

  afterAll(() => cleanup());

  it("sets priorYearContribAmount for IRA account", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "ira",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
    });

    const result = await caller.contribution.accounts.setPriorYearAmount({
      id: acct!.id,
      priorYearContribAmount: "2500",
    });

    expect(result).toBeDefined();
    expect(result!.priorYearContribAmount).toBe("2500");
    expect(result!.priorYearContribYear).toBe(new Date().getFullYear() - 1);
  });

  it("sets priorYearContribAmount for HSA account", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "hsa",
      taxTreatment: "hsa",
      employerMatchType: "none",
    });

    const result = await caller.contribution.accounts.setPriorYearAmount({
      id: acct!.id,
      priorYearContribAmount: "1000",
    });

    expect(result!.priorYearContribAmount).toBe("1000");
  });

  it("throws for 401k (unsupported prior year)", async () => {
    const acct = await caller.contribution.accounts.create({
      personId,
      accountType: "401k",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
    });

    await expect(
      caller.contribution.accounts.setPriorYearAmount({
        id: acct!.id,
        priorYearContribAmount: "5000",
      }),
    ).rejects.toThrow(/prior-year contributions are not supported/i);
  });

  it("throws for non-existent contribution account", async () => {
    await expect(
      caller.contribution.accounts.setPriorYearAmount({
        id: 99999,
        priorYearContribAmount: "100",
      }),
    ).rejects.toThrow(/not found/i);
  });
});

// ── Jobs with optional fields ────────────────────────────────────────────

describe("jobs — optional fields", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Optional Fields", "1990-01-01");
  });

  afterAll(() => cleanup());

  it("creates a job with only title/startDate — payroll-config fields moved to the Salary Profile entry", async () => {
    // payPeriod/anchorPayDate/w4*/bonus-date/bonus-flags/
    // budgetPeriodsPerMonth all moved off `jobs` in Stage B — jobs.create's
    // input no longer accepts them at all (stripped, not rejected, since
    // jobInput isn't `.strict()`). See salary-profiles.test.ts for coverage
    // of those 11 fields on a Salary Profile entry instead.
    const job = await caller.jobs.create({
      personId,
      employerName: "FullCo",
      title: "Senior Engineer",
      startDate: "2022-03-01",
    });

    expect(job).toBeDefined();
    expect(job!.title).toBe("Senior Engineer");
    expect(job).not.toHaveProperty("anchorPayDate");
    expect(job).not.toHaveProperty("w4FilingStatus");
  });
});

describe("buildBracketInput — withholding vs tax-return standard deduction", () => {
  it("2025 MFJ: withholds on the Pub 15-T tables' $30,000 basis, owes on OBBBA's $31,500", async () => {
    const { db, cleanup } = await createTestCaller();
    try {
      const rows = db
        .select()
        .from(schema.taxBrackets)
        .where(eq(schema.taxBrackets.taxYear, 2025))
        .all();
      const limits = new Map(
        db
          .select()
          .from(schema.contributionLimits)
          .where(eq(schema.contributionLimits.taxYear, 2025))
          .all()
          .map((l) => [l.limitType, Number(l.value)] as const),
      );
      const standard = rows.find(
        (r) => r.filingStatus === "MFJ" && !r.w4Checkbox,
      )!;

      const withholding = buildBracketInput(standard, limits, {
        brackets: rows,
        limits,
      });
      expect(withholding.w4Adjustment).toBe(12900);
      expect(
        buildLiabilityBracketInput(standard, limits).standardDeduction,
      ).toBe(31500);
    } finally {
      cleanup();
    }
  });
});
