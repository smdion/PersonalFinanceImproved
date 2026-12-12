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
import {
  adminSession,
  createTestCallerFor,
  seedJob,
  seedPerson,
} from "./setup";
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";
import {
  earnerPaychecks,
  payloadPaycheckData,
} from "@/server/services/projection/engine-payload/paychecks";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({
  paycheck: paycheckRouter,
});

const AS_OF = new Date("2027-03-07T12:00:00");
const brackets = sqliteSchema.taxBrackets;
const limitRows = sqliteSchema.contributionLimits;
const NOTE =
  "2027's withholding tables (Tax Brackets) are not all stored yet, so withholding reads 2026's. Add them in Settings → Reference Data.";

/** The 2027 paycheck (none picked, then 2027 picked), job net pay and the
 *  engine's paychecks, with 2027's withholding tables copied from 2026's,
 *  none stored, only the Single tables kept, or none stored and 2026's Single
 *  Step 2(c) table gone too. */
async function paycheck2027(
  tables: "copied" | "none" | "single only" | "none, no 2026 2(c)",
) {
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
    if (tables === "none, no 2026 2(c)")
      ctx.db
        .delete(brackets)
        .where(
          and(
            eq(brackets.taxYear, 2026),
            eq(brackets.filingStatus, "Single"),
            eq(brackets.w4Checkbox, true),
          ),
        )
        .run();
    const deduction = (year: number) =>
      Number(
        ctx.db
          .select()
          .from(limitRows)
          .where(
            and(
              eq(limitRows.taxYear, year),
              eq(limitRows.limitType, "standard_deduction_single"),
            ),
          )
          .get()!.value,
      );
    const singleStandard2026 = rows2026.find(
      (r) => r.filingStatus === "Single" && !r.w4Checkbox,
    )!.brackets;
    const tableFacts = {
      deduction2026: deduction(2026),
      deduction2027: deduction(2027),
      firstTaxed2026: singleStandard2026[1]!.threshold,
    };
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
    const netPay = requireJobNetPay(
      await computeJobNetPayPerCheck(ctx.rawDb, jobId, AS_OF),
    );
    const engine = earnerPaychecks(
      await payloadPaycheckData(ctx.rawDb, AS_OF, {}),
      [{ id: jobId, personId }],
    );
    return { asOfYear, picked, netPay, engine, tableFacts };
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
    // The chips: every year with stored limits, newest first, tables or not.
    expect(none.asOfYear).toMatchObject({
      taxYears: [2027, 2026, 2025],
      defaultTaxYear: 2027,
    });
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

  it("read on an earlier year's tables with no Step 2(c) table, line 1g takes that year's standard deduction", async () => {
    const { engine, tableFacts } = await paycheck2027("none, no 2026 2(c)");
    const { deduction2026, deduction2027, firstTaxed2026 } = tableFacts;
    // The fixture's limits differ between the years, so the case can tell them apart.
    expect(deduction2027).not.toBe(deduction2026);
    const [paycheck] = Object.values(engine.byPerson);
    expect(engine).toMatchObject({ taxYear: 2027, withholdingYear: 2026 });
    // Pub 15-T (2026) Worksheet 1A line 1g, Single: $8,600 (2026's $16,100 less
    // 2026's first taxed threshold), never 2027's deduction against 2026's table.
    expect(deduction2026 - firstTaxed2026).toBe(8_600);
    expect(paycheck!.taxBrackets.w4Adjustment).toBe(
      deduction2026 - firstTaxed2026,
    );
  });

  it("a year with only some statuses' tables reads the earlier year's, as the projection does", async () => {
    const none = await paycheck2027("none");
    const singleOnly = await paycheck2027("single only");

    expect(singleOnly.asOfYear).toEqual(none.asOfYear);
    expect(singleOnly.engine).toEqual(none.engine);
  });
});
