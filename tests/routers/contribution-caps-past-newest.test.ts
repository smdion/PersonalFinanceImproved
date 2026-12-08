/**
 * The clock past the newest stored tax year: the Contributions page and the
 * Contribution Profiles list cap at that year's limits grown from the newest
 * stored year, as the projection's year 0 does (`yearIrsLimits`), never at
 * no limit. Invented household; 2027's 401(k) limit 25,500 (IRS Notice
 * 2026-66) grown one year at the 2% default: 26,010.
 */
import "./setup-mocks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { cents } from "../fixtures/answer-key";
import { contributionRouter } from "@/server/routers/contribution";
import { contributionProfileRouter } from "@/server/routers/contribution-profiles";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  contributionProfile: contributionProfileRouter,
  paycheck: paycheckRouter,
});

/** After the Jan 1–Apr 15 window for last year's money. */
const AFTER_NEWEST = new Date("2028-06-15T12:00:00Z");

describe("contribution caps with the clock past the newest stored tax year", () => {
  let t: Awaited<ReturnType<typeof createTestCaller>>;
  let personId = 0;
  let profileId = 0;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AFTER_NEWEST });
    t = await createTestCaller();
    personId = await seedPerson(t.db, "Lee", "1985-03-01");
    const jobId = seedJob(t.db, personId, { annualSalary: "200000" });
    const accountId = seedContributionAccount(t.db, {
      personId,
      jobId,
      accountType: "401k",
    });
    profileId = seedContributionProfile(t.db, {
      name: "Past newest",
      contributionActiveFields: {
        contributionAccounts: {
          [String(accountId)]: {
            contributionValue: "40000",
            contributionMethod: "fixed_annual",
          },
        },
      },
    });
    t.sqlite.exec(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_ACTIVE_CONTRIB_PROFILE_ID}', '${profileId}')`,
    );
  });
  afterAll(() => {
    t.cleanup();
    vi.useRealTimers();
  });

  it("the Contributions page caps the 401(k) at 26,010 and shows that limit", async () => {
    const summary = await t.caller.contribution.computeSummary({
      contributionProfileId: profileId,
    });
    expect(summary.limits["401k_employee_limit"]).toBe(26_010);
    const person = summary.people.find((p) => p.person.id === personId)!;
    const k = person.accountTypes.find((a) => a.categoryKey === "401k")!;
    cents(k.employeeContrib, 26_010);
  });

  it("the Contribution Profiles list caps it the same", async () => {
    const list = await t.caller.contributionProfile.list();
    const row = list.find((p) => p.id === profileId)!;
    cents(row.summary.annualContributions, 26_010);
  });

  it("the Paycheck page caps it the same: 26,010 a year of pre-tax checks", async () => {
    const summary = await t.caller.paycheck.computeSummary();
    const paycheck = summary.people.find(
      (p) => p.person.id === personId,
    )!.paycheck!;
    const perCheck = paycheck.preTaxDeductions.reduce(
      (s, d) => s + d.amount,
      0,
    );
    // Each check rounds to the cent: within half a dollar over the year.
    expect(perCheck * paycheck.periodsPerYear).toBeCloseTo(26_010, 0);
  });
});
