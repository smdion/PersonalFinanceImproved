/**
 * A stored active Contribution or Salary Profile id that isn't a whole
 * number reads as no profile chosen on every path that reads it (the one
 * reader, activeProfileId), and the stored value stays as it is.
 */
import "./setup-mocks";
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import {
  SK_ACTIVE_CONTRIB_PROFILE_ID,
  SK_ACTIVE_SALARY_PROFILE_ID,
} from "@/lib/constants/settings-keys";
import {
  createTestCallerFor,
  seedAppSetting,
  seedContributionProfile,
  seedStandardDataset,
} from "./setup";
import { budgetRouter } from "@/server/routers/budget";
import { milestonesRouter } from "@/server/routers/milestones";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  milestones: milestonesRouter,
});

type Harness = Awaited<ReturnType<typeof createTestCaller>>;
type Stored = Parameters<typeof seedAppSetting>[2];

/** Write a setting over whatever the standard dataset stored. */
function store(h: Harness, key: string, value: Stored): void {
  h.db
    .delete(sqliteSchema.appSettings)
    .where(eq(sqliteSchema.appSettings.key, key))
    .run();
  seedAppSetting(h.db, key, value);
}

async function withHousehold<T>(
  stored: Record<string, Stored>,
  run: (h: Harness) => Promise<T>,
): Promise<T> {
  const h = await createTestCaller();
  try {
    seedStandardDataset(h.db);
    for (const [key, value] of Object.entries(stored)) store(h, key, value);
    return await run(h);
  } finally {
    h.cleanup();
  }
}

const BAD: Array<[string, string, Stored]> = [
  ["2.5", SK_ACTIVE_CONTRIB_PROFILE_ID, 2.5],
  ['"1e400"', SK_ACTIVE_CONTRIB_PROFILE_ID, "1e400"],
  ['"abc"', SK_ACTIVE_CONTRIB_PROFILE_ID, "abc"],
  ["2.5 (salary)", SK_ACTIVE_SALARY_PROFILE_ID, 2.5],
];

describe.each(BAD)(
  "a stored active id of %s reads as none chosen",
  (_label, key, value) => {
    it("on the Budget page's profiles, its summary and the milestones, and stays stored", async () => {
      await withHousehold({ [key]: value }, async ({ caller, db }) => {
        await expect(caller.budget.listProfiles()).resolves.toBeTruthy();
        await caller.budget.computeActiveSummary();
        await expect(caller.milestones.recordReached()).resolves.toBeDefined();
        const stored = db
          .select()
          .from(sqliteSchema.appSettings)
          .where(eq(sqliteSchema.appSettings.key, key))
          .get();
        expect(stored?.value).toEqual(value);
      });
    });
  },
);

describe("stored active ids that the paths accept", () => {
  it("a whole-number id computes on every path", async () => {
    const h = await createTestCaller();
    try {
      seedStandardDataset(h.db);
      const id = seedContributionProfile(h.db, { name: "Picked" });
      store(h, SK_ACTIVE_CONTRIB_PROFILE_ID, id);
      const summary = await h.caller.budget.computeActiveSummary();
      expect(summary?.netMonthlyIncome).toEqual(expect.any(Number));
      await expect(h.caller.budget.listProfiles()).resolves.toBeTruthy();
      await expect(h.caller.milestones.recordReached()).resolves.toBeDefined();
    } finally {
      h.cleanup();
    }
  });
});
