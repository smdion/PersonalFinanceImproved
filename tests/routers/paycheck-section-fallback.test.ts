/**
 * A year whose limits are stored before its Pub 15-T: the paycheck, a picked
 * year and job net pay read the newest earlier year's withholding tables, as
 * the projection does, never an empty paycheck; the engine's gap-year
 * paychecks grow those tables from their own year. Invented household only.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

import { and, eq, ne } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { adminSession, createTestCaller, seedJob, seedPerson } from "./setup";
import { computeJobNetPayPerCheck } from "@/server/services/paycheck/job-net-pay";
import { earnerPaychecks } from "@/server/services/projection/engine-payload/paychecks";

const AS_OF = new Date("2027-03-07T12:00:00");
const brackets = sqliteSchema.taxBrackets;
const NOTE =
  "2027's withholding tables (Tax Brackets) are not all stored yet, so withholding reads 2026's. Add them in Settings → Reference Data.";

/** The 2027 paycheck (none picked, then 2027 picked), job net pay and the
 *  engine's paychecks, with 2027's withholding tables copied from 2026's,
 *  none stored, or only the Single tables kept. */
async function paycheck2027(tables: "copied" | "none" | "single only") {
  vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
  const ctx = await createTestCaller(adminSession);
  try {
    const personId = await seedPerson(ctx.db, "Table Reader", "1985-06-15");
    const jobId = seedJob(ctx.db, personId, {
      annualSalary: "150000",
      payPeriod: "biweekly",
      w4FilingStatus: "Single",
    });
    const rows2026 = ctx.db
      .select()
      .from(brackets)
      .where(eq(brackets.taxYear, 2026))
      .all();
    const in2027 = eq(brackets.taxYear, 2027);
    ctx.db
      .delete(brackets)
      .where(
        tables === "single only"
          ? and(in2027, ne(brackets.filingStatus, "Single"))
          : in2027,
      )
      .run();
    if (tables === "copied")
      for (const row of rows2026)
        ctx.db
          .insert(brackets)
          .values({
            taxYear: 2027,
            filingStatus: row.filingStatus,
            w4Checkbox: row.w4Checkbox,
            brackets: row.brackets,
          })
          .run();
    const asOfYear = await ctx.caller.paycheck.computeSummary();
    const picked = await ctx.caller.paycheck.computeSummary({
      taxYearOverride: 2027,
    });
    const netPay = await computeJobNetPayPerCheck(ctx.rawDb, jobId, AS_OF);
    const engine = await earnerPaychecks(ctx.rawDb, AS_OF, {}, [
      { id: jobId, personId },
    ]);
    return { asOfYear, picked, netPay, engine };
  } finally {
    ctx.cleanup();
    vi.useRealTimers();
  }
}

describe("a year with limits stored before its withholding tables", () => {
  it("prices the paycheck on the newest earlier year's tables, named in a note", async () => {
    const copied = await paycheck2027("copied");
    const none = await paycheck2027("none");

    expect(copied.asOfYear.taxYear).toBe(2027);
    expect(copied.asOfYear.people[0]!.paycheck).not.toBeNull();
    for (const summary of ["asOfYear", "picked"] as const) {
      const { unknownTypeNotes, ...figures } = none[summary];
      const { unknownTypeNotes: copiedNotes, ...copiedFigures } =
        copied[summary];
      expect(figures).toEqual(copiedFigures);
      expect(copiedNotes).toEqual([]);
      expect(unknownTypeNotes).toEqual([NOTE]);
    }
    expect(none.netPay).toEqual(copied.netPay);
    // Same input; the engine grows the tables from 2026, the limits from 2027.
    expect(none.engine.byPerson).toEqual(copied.engine.byPerson);
    expect(none.engine).toMatchObject({ taxYear: 2027, withholdingYear: 2026 });
    expect(copied.engine).toMatchObject({
      taxYear: 2027,
      withholdingYear: 2027,
    });
  });

  it("a year with only some statuses' tables reads the earlier year's, as the projection does", async () => {
    const none = await paycheck2027("none");
    const singleOnly = await paycheck2027("single only");

    expect(singleOnly.asOfYear).toEqual(none.asOfYear);
    expect(singleOnly.engine).toEqual(none.engine);
  });
});
