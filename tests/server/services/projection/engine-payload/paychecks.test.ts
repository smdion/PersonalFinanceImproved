/** The Projection's earner paychecks are the Paycheck page's: the same input, the same net. A
 *  gap year's take-home is that paycheck's net at the year's pay (decision D7, payload/D7). */
import "../../../../routers/setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  seedContributionAccount,
  seedContributionProfile,
  seedStandardDataset,
} from "../../../../routers/setup";
import { createTestCaller } from "../../../../routers/setup-app";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { calculatePaycheck } from "@/lib/pure/paycheck/per-check";
import * as schema from "@/lib/db/schema-sqlite";

describe("payload/D7: each earner's paycheck is the Paycheck page's", () => {
  let testCaller: Awaited<ReturnType<typeof createTestCaller>>;
  let personId: number;
  let profileId: number;

  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-14T12:00:00Z"));
    return createTestCaller().then((t) => {
      testCaller = t;
      const { db } = t;
      const seeded = seedStandardDataset(db);
      personId = seeded.personId;
      db.insert(schema.retirementSettings)
        .values({
          personId,
          retirementAge: 65,
          endAge: 95,
          returnAfterRetirement: "0.06",
          annualInflation: "0.03",
          withdrawalRate: "0.04",
          filingStatus: "Single",
        })
        .run();
      // A pre-tax deduction, a 6% 401(k), a switched-off 401(k) row the
      // paycheck leaves out, and the person's own IRA (not payroll money).
      const dental = db
        .insert(schema.paycheckDeductions)
        .values({
          jobId: seeded.jobId,
          deductionName: "Dental",
          isPretax: true,
          ficaExempt: true,
        })
        .returning({ id: schema.paycheckDeductions.id })
        .get().id;
      const job401k = seedContributionAccount(db, {
        personId,
        jobId: seeded.jobId,
      });
      const off401k = seedContributionAccount(db, {
        personId,
        jobId: seeded.jobId,
        isActive: false,
      });
      const ira = seedContributionAccount(db, {
        personId,
        jobId: null,
        accountType: "ira",
      });
      profileId = seedContributionProfile(db, {
        name: "Paycheck",
        contributionActiveFields: {
          contributionAccounts: {
            [String(job401k)]: {
              contributionValue: "6",
              contributionMethod: "percent_of_salary",
            },
            [String(off401k)]: {
              contributionValue: "500",
              contributionMethod: "fixed_per_period",
            },
            [String(ira)]: {
              contributionValue: "7000",
              contributionMethod: "fixed_annual",
            },
          },
          deductions: { [String(dental)]: { amountPerPeriod: "25" } },
        },
      });
    });
  });

  afterAll(async () => {
    await testCaller.cleanup();
    vi.useRealTimers();
  });

  it("payload/D7 the payload's paycheck nets what the Paycheck page shows", async () => {
    const data = await fetchRetirementData(testCaller.rawDb, {
      contributionProfileId: profileId,
    });
    // The payload's paychecks read the profile ids its data was read under.
    const payload = await buildEnginePayload(testCaller.rawDb, data, {
      asOf: new Date(),
    });
    const paychecks = payload!.baseEngineInput.paychecks;
    const paycheck = paychecks?.byPerson[personId];
    // The tables are the plan's as-of year's (its snapshot's, 2025): the
    // Paycheck page's with that year picked.
    expect(paychecks?.taxYear).toBe(2025);
    const page = await testCaller.caller.paycheck.computeSummary({
      contributionProfileId: profileId,
      taxYearOverride: 2025,
    });
    expect(page.taxYear).toBe(2025);
    const shown = page.people.find((p) => p.person.id === personId)?.paycheck;
    expect(paycheck).toBeDefined();
    expect(shown).toBeDefined();
    expect(calculatePaycheck(paycheck!).netPay).toBe(shown!.netPay);
    // The dental line is on it; the switched-off row isn't.
    expect(paycheck!.deductions.map((d) => d.name)).toContain("Dental");
    const perCheck = paycheck!.contributionAccounts.map(
      (a) => a.perPeriodContribution,
    );
    expect(perCheck).not.toContain(500);
  });
});
