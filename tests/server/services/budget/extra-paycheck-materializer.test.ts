/**
 * Extra-paycheck materializer tests.
 *
 * Covers the delete/reinsert regeneration cycle in
 * src/server/services/budget/extra-paycheck-materializer.ts — specifically that it
 * no longer destroys history (rows before the current month) or orphans
 * settlement records (rows with any row in savings_planned_tx_settlements),
 * both of which the original blanket "delete all source='rule' rows" did.
 *
 * getExtraPaycheckMonthKeys (the biweekly-3-paycheck-month detector) is
 * mocked out here — its own correctness is covered by paycheck.test.ts.
 * isExtraPaycheckBudgetMode is the real one: it picks the jobs walked.
 * This file is only exercising the materializer's transaction logic.
 */
import "../../../helpers/setup-mocks";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ExtraPaycheckRoutingData } from "@/lib/db/schema-pg";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import { createTestDb, type TestDbContext } from "../../../helpers/db-harness";
import { materializeExtraPaycheckSavings } from "@/server/services/budget/extra-paycheck-materializer";
import { eq } from "drizzle-orm";
import { SK_ACTIVE_SALARY_PROFILE_ID } from "@/lib/constants/settings-keys";

const mockGetExtraPaycheckMonthKeys = vi.fn();
vi.mock("@/lib/pure/paycheck/extra-paycheck-months", async (importActual) => {
  const actual =
    await importActual<
      typeof import("@/lib/pure/paycheck/extra-paycheck-months")
    >();
  return {
    ...actual,
    getExtraPaycheckMonthKeys: (...args: unknown[]) =>
      mockGetExtraPaycheckMonthKeys(...args),
  };
});

describe("materializeExtraPaycheckSavings", () => {
  let ctx: TestDbContext;
  let goalId: number;
  let salaryProfileId: number;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T00:00:00Z"));
    mockGetExtraPaycheckMonthKeys.mockReturnValue(["2026-06-01", "2026-07-01"]);

    ctx = await createTestDb();
    ctx.db
      .insert(ctx.schema.people)
      .values({
        id: 1,
        name: "Test",
        dateOfBirth: "1990-01-01",
        isPrimaryUser: true,
      })
      .run();
    const [goal] = ctx.db
      .insert(ctx.schema.savingsGoals)
      .values({ name: "Travel", isActive: true })
      .returning()
      .all();
    goalId = goal!.id;
    ctx.db
      .insert(ctx.schema.jobs)
      .values({
        id: 1,
        personId: 1,
        employerName: "TestCo",
        startDate: "2020-01-01",
      })
      .run();
    // extraPaycheckRouting/payPeriod/anchorPayDate/w4FilingStatus all moved
    // off `jobs` to the Salary Profile entry (Stage B, then this session's
    // routing move) — the materializer reads them from the job's entry in
    // the globally-active Salary Profile.
    const [salaryProfile] = ctx.db
      .insert(ctx.schema.salaryProfiles)
      .values({
        name: "Test Salary Profile",
        salaries: {
          "1": {
            salary: 100000,
            bonusPercent: 0,
            bonusMultiplier: 1,
            monthsInBonusYear: 12,
            bonusOverride: null,
            payPeriod: "biweekly",
            payWeek: "even",
            anchorPayDate: "2026-01-02",
            budgetPeriodsPerMonth: null,
            w4FilingStatus: "MFJ",
            w4Box2cChecked: false,
            additionalFedWithholding: 0,
            bonusMonth: null,
            bonusDayOfMonth: null,
            extraPaycheckRouting: {
              rules: [
                {
                  from: "2026-01",
                  to: null,
                  splits: [{ goalId, pct: 100 }],
                },
              ],
              baseNetPayPerCheck: 1000,
            },
          },
        },
      })
      .returning()
      .all();
    salaryProfileId = salaryProfile!.id;
    ctx.db
      .insert(ctx.schema.appSettings)
      .values({
        key: SK_ACTIVE_SALARY_PROFILE_ID,
        value: salaryProfile!.id,
      })
      .onConflictDoUpdate({
        target: ctx.schema.appSettings.key,
        set: { value: salaryProfile!.id },
      })
      .run();
  });

  /** Patch job 1's extraPaycheckRouting field in the active Salary
   *  Profile's entry — same read-modify-write shape
   *  writeJobExtraPaycheckRouting (savings.ts) does. */
  function updateRouting(routing: ExtraPaycheckRoutingData | null): void {
    const [row] = ctx.db
      .select()
      .from(ctx.schema.salaryProfiles)
      .where(eq(ctx.schema.salaryProfiles.id, salaryProfileId))
      .all();
    const salaries = row!.salaries as Record<string, SalaryEntry>;
    ctx.db
      .update(ctx.schema.salaryProfiles)
      .set({
        salaries: {
          ...salaries,
          "1": { ...salaries["1"]!, extraPaycheckRouting: routing },
        },
      })
      .where(eq(ctx.schema.salaryProfiles.id, salaryProfileId))
      .run();
  }

  afterEach(() => {
    ctx.cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  function ruleRows() {
    return ctx.db
      .select()
      .from(ctx.schema.savingsPlannedTransactions)
      .where(eq(ctx.schema.savingsPlannedTransactions.source, "rule"))
      .all();
  }

  it("materializes rows for the desired months", async () => {
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    const rows = ruleRows();
    expect(rows.map((r) => r.transactionDate).sort()).toEqual([
      "2026-06-01",
      "2026-07-01",
    ]);
    expect(Number(rows[0]!.amount)).toBe(1000);
  });

  it("materializes nothing for a job paused via the Savings/Budget toggle (enabled: false), and cleans up rows from a prior enabled run", async () => {
    // First confirm rows exist while enabled (today's default).
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    expect(ruleRows().length).toBeGreaterThan(0);

    // Pause routing without touching the configured rule — same shape the
    // savings.extraPaycheckRouting.setEnabled mutation persists.
    updateRouting({
      rules: [
        {
          from: "2026-01",
          to: null,
          splits: [{ goalId, pct: 100 }],
        },
      ],
      baseNetPayPerCheck: 1000,
      enabled: false,
    });

    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    expect(ruleRows()).toEqual([]);
  });

  it("writes no rows for a routing saved without base pay, and clears earlier ones (absent, never $0)", async () => {
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    expect(ruleRows().length).toBeGreaterThan(0);

    updateRouting({
      rules: [{ from: "2026-01", to: null, splits: [{ goalId, pct: 100 }] }],
    });

    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    expect(ruleRows()).toEqual([]);
  });

  it("preserves a rule row dated before the current month across regeneration", async () => {
    // Simulate a historical row that predates this fix — the old blanket
    // delete would have wiped this on the very next materialize call.
    ctx.db
      .insert(ctx.schema.savingsPlannedTransactions)
      .values({
        goalId,
        transactionDate: "2026-01-01",
        amount: "1000",
        description: "Test",
        source: "rule",
      })
      .run();

    await materializeExtraPaycheckSavings(ctx.db as never, new Date());

    const rows = ruleRows();
    const jan = rows.find((r) => r.transactionDate === "2026-01-01");
    expect(jan).toBeDefined();
  });

  it("preserves a settled current-month row instead of duplicating it", async () => {
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    const juneRow = ruleRows().find((r) => r.transactionDate === "2026-06-01");
    expect(juneRow).toBeDefined();

    ctx.db
      .insert(ctx.schema.savingsPlannedTxSettlements)
      .values({ plannedTxId: juneRow!.id, occurrenceMonth: "2026-06-01" })
      .run();

    // Change what the routing would generate for June, to prove the
    // preserved row keeps its original amount rather than being
    // regenerated with the new one.
    updateRouting({
      rules: [
        {
          from: "2026-01",
          to: null,
          splits: [{ goalId, pct: 100 }],
        },
      ],
      baseNetPayPerCheck: 5000,
    });

    await materializeExtraPaycheckSavings(ctx.db as never, new Date());

    const juneRows = ruleRows().filter(
      (r) => r.transactionDate === "2026-06-01",
    );
    // Exactly one row for June — no duplicate inserted alongside the
    // preserved, settled one.
    expect(juneRows).toHaveLength(1);
    expect(juneRows[0]!.id).toBe(juneRow!.id);
    expect(Number(juneRows[0]!.amount)).toBe(1000); // unchanged, not regenerated to 5000

    // July had no settlement, so it should have regenerated with the new amount.
    const julyRow = ruleRows().find((r) => r.transactionDate === "2026-07-01");
    expect(Number(julyRow!.amount)).toBe(5000);
  });

  it("a settlement on a rule row survives regeneration (not cascade-deleted)", async () => {
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    const juneRow = ruleRows().find((r) => r.transactionDate === "2026-06-01");
    ctx.db
      .insert(ctx.schema.savingsPlannedTxSettlements)
      .values({ plannedTxId: juneRow!.id, occurrenceMonth: "2026-06-01" })
      .run();

    await materializeExtraPaycheckSavings(ctx.db as never, new Date());
    await materializeExtraPaycheckSavings(ctx.db as never, new Date());

    const settlements = ctx.db
      .select()
      .from(ctx.schema.savingsPlannedTxSettlements)
      .all();
    expect(settlements).toHaveLength(1);
    expect(settlements[0]!.plannedTxId).toBe(juneRow!.id);
  });
});
