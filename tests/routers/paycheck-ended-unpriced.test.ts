/**
 * A job that ended this year that Paycheck can't price (no withholding table for its W-4 status
 * and step 2(c) box, or no Salary Profile entry): its pay isn't counted, and a note names the job
 * and why, as the Projection's note does. Absent is a state, never $0 unsaid. Invented household
 * only.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import { createTestCallerFor, seedJob, seedPerson } from "./setup";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({ paycheck: paycheckRouter });

const NOW = new Date("2026-08-14T12:00:00");
const OLD_END = "2026-05-22";
const NOT_COUNTED = "so Paycheck and Taxes don't count its pay this year.";
const NO_TABLE = `The job at Gone Co (ended 2026-05-22) has no withholding table (Tax Brackets) for its W-4 status and step 2(c) box, ${NOT_COUNTED} Add the table in Settings → Reference Data.`;
const NO_SALARY = `The job at Gone Co (ended 2026-05-22) has no salary in the active Salary Profile, ${NOT_COUNTED} Add its salary on the Paycheck page.`;

/** The summary for Alex, whose job at Gone Co ended on OLD_END (with no withholding table for
 *  its W-4, or no Salary Profile entry), with or without a job started after it, on `picked`. */
async function summary(
  gone: "no table" | "no entry",
  current: boolean,
  picked?: number,
) {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const ctx = await createTestCaller();
  try {
    const personId = await seedPerson(ctx.db, "Alex", "1980-03-03");
    const ended = { employerName: "Gone Co", endDate: OLD_END };
    if (gone === "no entry")
      ctx.db
        .insert(schema.jobs)
        .values({ personId, startDate: "2015-01-01", ...ended })
        .run();
    else {
      seedJob(ctx.db, personId, { ...ended, w4Box2cChecked: true });
      ctx.db
        .delete(schema.taxBrackets)
        .where(
          and(
            eq(schema.taxBrackets.filingStatus, "MFJ"),
            eq(schema.taxBrackets.w4Checkbox, true),
          ),
        )
        .run();
    }
    if (current)
      seedJob(ctx.db, personId, {
        employerName: "New Co",
        annualSalary: "104000",
        payWeek: "even",
        anchorPayDate: "2026-06-05",
        startDate: "2026-06-01",
      });
    return await ctx.caller.paycheck.computeSummary(
      picked === undefined ? undefined : { taxYearOverride: picked },
    );
  } finally {
    ctx.cleanup();
    vi.useRealTimers();
  }
}

describe("paycheck: an ended job Paycheck can't price", () => {
  it("no job now, no withholding table: no pay counted, and the note names the job and why", async () => {
    const s = await summary("no table", false);
    expect(s.people[0]!.earnings).toBeNull();
    expect(s.householdIncome).toBeNull();
    expect(s.unknownTypeNotes).toContain(NO_TABLE);
    // Taxes reads the person's own notes.
    expect(s.people[0]!.unpricedNotes).toEqual([NO_TABLE]);
  });

  it("no job now, no Salary Profile entry: the note says it has no salary", async () => {
    const s = await summary("no entry", false);
    expect(s.people[0]!.earnings).toBeNull();
    expect(s.unknownTypeNotes).toContain(NO_SALARY);
  });

  it("a job started after it: the new job counts, and the ended one is named", async () => {
    const s = await summary("no table", true);
    expect(s.people[0]!).toMatchObject({
      yearPayNote: { startDate: "2026-06-01", missingEndedJob: true },
    });
    expect(s.householdIncome!.salary).toBeGreaterThan(0);
    expect(s.unknownTypeNotes).toContain(NO_TABLE);
  });
});
