/**
 * Lists the user sees name a full order, so PostgreSQL lists their rows as
 * SQLite does. Rows are saved out of that order, and a unique index that
 * would answer the order is dropped, so neither database's plan decides.
 * Invented rows only.
 */
import "./setup-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema-sqlite";
import { createTestCallerFor, seedPerformanceAccount } from "./setup";
import { netWorthRouter } from "@/server/routers/net-worth";
import { settingsRouter } from "@/server/routers/settings";

const createTestCaller = createTestCallerFor({
  netWorth: netWorthRouter,
  settings: settingsRouter,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
let t: Ctx;

beforeEach(async () => {
  t = await createTestCaller();
});
afterEach(() => t.cleanup());

const INVENTED_YEAR = 2099;

describe("lists in one order on either database", () => {
  it("a year's withholding brackets list the W-4 box unchecked first", async () => {
    t.sqlite.exec('DROP INDEX "tax_brackets_year_status_checkbox_idx"');
    for (const w4Checkbox of [true, false])
      t.db
        .insert(schema.taxBrackets)
        .values({
          taxYear: INVENTED_YEAR,
          filingStatus: "Single",
          w4Checkbox,
          brackets: [{ threshold: 0, baseWithholding: 0, rate: 0.1 }],
        })
        .run();
    const rows = await t.caller.settings.taxBrackets.list();
    const invented = rows.filter((r) => r.taxYear === INVENTED_YEAR);
    expect(invented.map((r) => r.w4Checkbox)).toEqual([false, true]);
  });

  it("a snapshot's per-account totals list by account, rows tied to none first", async () => {
    const first = seedPerformanceAccount(t.db, { accountLabel: "Invented A" });
    const second = seedPerformanceAccount(t.db, { accountLabel: "Invented B" });
    const snapshot = t.db
      .insert(schema.portfolioSnapshots)
      .values({ snapshotDate: "2024-12-31" })
      .returning({ id: schema.portfolioSnapshots.id })
      .get();
    for (const performanceAccountId of [second, null, first])
      t.db
        .insert(schema.portfolioAccounts)
        .values({
          snapshotId: snapshot.id,
          performanceAccountId,
          amount: "100",
          taxType: "preTax",
          institution: "Fidelity",
          accountType: "401k",
        })
        .run();
    const [totals] = await t.caller.netWorth.listSnapshotTotals();
    expect(totals?.byAccount.map((a) => a.key)).toEqual([
      "other",
      String(first),
      String(second),
    ]);
  });
});
