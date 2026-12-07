/**
 * Two budget profiles marked active (no index stops it) read as the lowest
 * id on either database, whatever order the rows are stored in: PostgreSQL
 * returns a table's rows in storage order, SQLite in id order.
 */
import "./setup-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  adminSession,
  createTestCallerFor,
  seedContributionProfile,
  seedPerson,
  seedRetirementProfile,
  seedSalaryProfile,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import { getActiveBudgetApi, cacheGet } from "@/lib/budget-api";
import { budgetRouter } from "@/server/routers/budget";
import { settingsRouter } from "@/server/routers/settings";
import { syncRouter } from "@/server/routers/sync";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  settings: settingsRouter,
  sync: syncRouter,
});

vi.mock("@/lib/budget-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/budget-api")>()),
  getActiveBudgetApi: vi.fn(),
  cacheGet: vi.fn(),
}));

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
let t: Ctx;

beforeEach(async () => {
  vi.mocked(getActiveBudgetApi).mockResolvedValue("none");
  vi.mocked(cacheGet).mockResolvedValue(null);
  t = await createTestCaller(adminSession);
  await seedPerson(t.db, "Invented Person");
});
afterEach(() => t.cleanup());

/** A budget app cache holding only its accounts list. */
const accountsOnly = async (_db: unknown, _service: unknown, key: string) =>
  key === "accounts" ? { data: [], fetchedAt: new Date() } : null;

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

  it("listProfiles marks only the lowest id active and names the other", async () => {
    seedActive(order);
    const listed = await t.caller.budget.listProfiles();
    const read = listed.filter((p) => p.isActive);
    const others = listed.filter((p) => p.alsoMarkedActive);
    expect(read.map((p) => p.id)).toEqual([LOW]);
    expect(others.map((p) => p.id)).toEqual([HIGH]);
  });

  it("the profile stored active but not read can be deleted; the one read can't", async () => {
    seedActive(order);
    const deleteRead = t.caller.budget.deleteProfile({ id: LOW });
    await expect(deleteRead).rejects.toThrow(/active/);
    await t.caller.budget.deleteProfile({ id: HIGH });
    expect(activeIds()).toEqual([LOW]);
  });

  it("the integrations preview marks only the lowest id active", async () => {
    seedActive(order);
    vi.mocked(getActiveBudgetApi).mockResolvedValue("ynab");
    vi.mocked(cacheGet).mockImplementation(accountsOnly as never);
    t.sqlite.exec(
      "INSERT INTO api_connections (service, config) VALUES ('ynab', '{}')",
    );
    const preview = await t.caller.sync.getPreview({ service: "ynab" });
    if (!preview.synced) throw new Error("expected synced:true");
    const available = preview.profile.availableProfiles;
    const read = available.filter((p) => p.isActive).map((p) => p.id);
    expect(read).toEqual([LOW]);
    expect(preview.profile.linkedProfileName).toBe(`Invented budget ${LOW}`);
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
