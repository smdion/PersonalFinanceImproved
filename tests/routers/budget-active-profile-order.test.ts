/**
 * Two budget profiles marked active (no index stops it) read as the lowest
 * id on either database, whatever order the rows are stored in: PostgreSQL
 * returns a table's rows in storage order, SQLite in id order.
 */
import "./setup-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  adminSession,
  createTestCaller,
  seedContributionProfile,
  seedPerson,
  seedRetirementProfile,
  seedSalaryProfile,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
let t: Ctx;

beforeEach(async () => {
  t = await createTestCaller(adminSession);
  await seedPerson(t.db, "Invented Person");
});
afterEach(() => t.cleanup());

const LOW = 40;
const HIGH = 50;

function seedActive(ids: number[]) {
  for (const id of ids)
    t.db
      .insert(schema.budgetProfiles)
      .values({
        id,
        name: `Invented budget ${id}`,
        isActive: true,
        columnLabels: ["Standard"],
      })
      .run();
}

function activeIds() {
  return t.db
    .select({ id: schema.budgetProfiles.id })
    .from(schema.budgetProfiles)
    .where(eq(schema.budgetProfiles.isActive, true))
    .all()
    .map((r) => r.id)
    .sort((a, b) => a - b);
}

describe.each([
  ["lower id stored first", [LOW, HIGH]],
  ["higher id stored first", [HIGH, LOW]],
])("two budget profiles marked active, %s", (_, order) => {
  it("the active summary reads the lowest id", async () => {
    seedActive(order);
    const summary = await t.caller.budget.computeActiveSummary({});
    expect(summary.profile?.id).toBe(LOW);
  });

  it("a Plan naming the higher id makes it the only active one", async () => {
    seedActive(order);
    const plan = await t.caller.settings.scenarios.create({
      name: "Invented plan",
      salaryProfileId: seedSalaryProfile(t.db, { name: "Invented salary" }),
      contributionProfileId: seedContributionProfile(t.db, {
        name: "Invented contributions",
      }),
      budgetProfileId: HIGH,
      retirementProfileId: await seedRetirementProfile(t.db, "Invented"),
    });
    await t.caller.settings.scenarios.activate({ id: plan!.id });
    expect(activeIds()).toEqual([HIGH]);
  });
});
