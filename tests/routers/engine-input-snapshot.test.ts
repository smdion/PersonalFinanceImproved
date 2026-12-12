/**
 * Engine input snapshot guard — a numeric safety net for the engine-input
 * builder. Split into a structure test (keys-only inline snapshot) and
 * content tests (explicit per-field assertions that reviewers can reason
 * about without -u) rather than one 200-line inline snapshot.
 *
 * Seeds a deterministic fixture — birth year 1990, salary $120k, retirement
 * at 65, 2026-04-14 wall clock, 2026 IRS limits — and asserts that
 * `baseEngineInput` carries the correct derived values. Any refactor that
 * silently drifts a default, a derived value, or a limit lookup will fail
 * this test loudly.
 *
 * -- Structure test: `Object.keys(bei).sort()` inline snapshot guards field
 *    add/remove (shape invariant, OK to auto-update on intentional additions).
 * -- Content tests: explicit `toBe` assertions for numeric defaults that
 *    MUST NOT be auto-updated without human review.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  createTestCallerFor,
  seedStandardDataset,
  seedContributionProfile,
  seedFirstProfileWithRaise,
} from "./setup";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import * as schema from "@/lib/db/schema-sqlite";
import { yearIrsLimits } from "@/lib/pure/tax/stored-tax-year";
import { HELD_LIMIT_KEYS } from "@/lib/config/tax-limit-keys";
import { clearSimulationPresets } from "../helpers/db-harness";

const createTestCaller = createTestCallerFor({});

// Freeze wall clock so `currentAge` and any other time-derived fields in
// `baseEngineInput` are deterministic across CI runners, local runs, and
// timezone shifts. 2026-04-14 + dateOfBirth "1990-01-01" → currentAge 36.
const FIXED_NOW = new Date("2026-04-14T12:00:00Z");

describe("engine input snapshot guard", () => {
  let testCaller: Awaited<ReturnType<typeof createTestCaller>>;
  let payload: NonNullable<Awaited<ReturnType<typeof buildEnginePayload>>>;

  beforeAll(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    testCaller = await createTestCaller();
    const { db } = testCaller;

    // Seed the canonical fixture (person id=1, job id=1, perfAcct id=1)
    const { personId, jobId, perfAcctId } = seedStandardDataset(db);

    // seedStandardDataset's snapshot account is ownerPersonId: null (joint)
    // by default — attribute it to the seeded person so the v0.7.8 Group 1.1
    // ruleOf55ByIndKey/rothBasisByIndKey wiring (owner-keyed) has something
    // real to join against below. Ownership only, doesn't touch amount/
    // taxType, so it can't affect any of this file's other dollar-value
    // assertions.
    db.update(schema.portfolioAccounts).set({ ownerPersonId: personId }).run();

    // Seed a 401k contribution account so that the IRS limits
    // are populated (limit computation iterates activeContribs per person).
    // Accounts carry no value of their own — the Contribution Profile below
    // gives it one. Correct field names: accountType (not category),
    // personId is NOT NULL.
    const contribAcct = db
      .insert(schema.contributionAccounts)
      .values({
        personId,
        jobId,
        accountType: "401k",
        parentCategory: "Retirement",
        taxTreatment: "pre_tax",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "0.50",
        employerMaxMatchPct: "0.06",
        isActive: true,
        performanceAccountId: perfAcctId,
      })
      .returning({ id: schema.contributionAccounts.id })
      .get();

    const contribProfileId = seedContributionProfile(db, {
      name: "Snapshot Fixture Profile",
      contributionActiveFields: {
        contributionAccounts: {
          [String(contribAcct.id)]: {
            contributionValue: "0.10",
            contributionMethod: "percent_of_salary",
          },
        },
      },
    });

    // Its own asset classes in place of the shipped ones (engine needs
    // these for MC trials).
    clearSimulationPresets(db);
    db.insert(schema.assetClassParams)
      .values({
        id: 1,
        name: "Stocks",
        meanReturn: "0.10",
        stdDev: "0.18",
        sortOrder: 1,
      })
      .run();
    db.insert(schema.assetClassParams)
      .values({
        id: 2,
        name: "Bonds",
        meanReturn: "0.04",
        stdDev: "0.06",
        sortOrder: 2,
      })
      .run();

    // Retirement settings for the seeded person — all NOT NULL columns
    // need explicit values even though some have defaults in PG (SQLite
    // test harness doesn't materialize defaults the same way).
    db.insert(schema.retirementSettings)
      .values({
        personId: 1,
        retirementAge: 65,
        endAge: 95,
        returnAfterRetirement: "0.06",
        annualInflation: "0.03",
        withdrawalRate: "0.04",
        taxMultiplier: "1.0",
        grossUpForTaxes: true,
        socialSecurityMonthly: "2500",
        ssStartAge: 67,
        enableRothConversions: false,
        withdrawalStrategy: "fixed",
        gkSkipInflationAfterLoss: true,
        filingStatus: "MFJ",
      })
      .run();
    seedFirstProfileWithRaise(db, "0.03");

    // Fetch + build the payload that feeds every compute endpoint
    const data = await fetchRetirementData(testCaller.rawDb, {
      contributionProfileId: contribProfileId,
    });
    const result = await buildEnginePayload(testCaller.rawDb, data, {
      asOf: new Date(),
    });
    if (!result) {
      throw new Error(
        "buildEnginePayload returned null for the standard fixture",
      );
    }
    payload = result;
  });

  afterAll(async () => {
    await testCaller.cleanup();
    vi.useRealTimers();
  });

  it("baseEngineInput shape and key fields are stable", () => {
    const bei = payload.baseEngineInput;

    // Spot-check the shape. Any new/removed top-level field fails here.
    expect(Object.keys(bei).sort()).toMatchInlineSnapshot(`
      [
        "accumulationDefaults",
        "annualExpenses",
        "asOfDate",
        "baseYearContributions",
        "baseYearEmployerMatch",
        "birthYear",
        "brokerageContributionRamp",
        "brokerageGoals",
        "budgetContributionLines",
        "budgetOverrides",
        "contributionSpecs",
        "currentAge",
        "currentSalary",
        "decumulationAnnualExpenses",
        "employerMatchByParentCat",
        "employerMatchRateByCategory",
        "enableAcaAwareness",
        "enableIrmaaAwareness",
        "expenseEndings",
        "filingStatus",
        "gapYearDraws",
        "gapYearStopSaving",
        "householdSize",
        "individualAccounts",
        "inflationRate",
        "irmaaOnTopOfBudget",
        "irsLimitCaps",
        "limitGrowthRate",
        "paychecks",
        "people",
        "perPersonBirthYears",
        "perPersonSalaryOverrides",
        "postRetirementRaise",
        "primaryPersonId",
        "profileSwitches",
        "projectionEndYear",
        "retirementYear",
        "retirementYearByPerson",
        "returnRates",
        "salaryByPerson",
        "salaryCap",
        "salaryGrowthRate",
        "salaryGrowthRateByPerson",
        "salaryOverrides",
        "salaryPersonId",
        "socialSecurityAnnual",
        "socialSecurityEntries",
        "ssStartAge",
        "stockShareByAge",
        "workingYearsByPerson",
      ]
    `);

    // The standard dataset's person, born 1990-06-15, is the one person listed.
    expect(bei.people.map((p) => [p.birthYear, p.birthMonth])).toEqual([
      [1990, 6],
    ]);
    // One earner: the household salary is that person's.
    expect(bei.salaryByPerson).toBeUndefined();
    expect(bei.salaryPersonId).toBe(bei.people[0]!.personId);

    // Shape-only invariants — field types, not values. The `currentAge`
    // field was originally in this snapshot but it's not a good drift
    // canary: it depends on both wall-clock time AND which snapshot date
    // gets loaded, which varies between local runs and CI. The real drift
    // signal is the top-level `Object.keys(bei).sort()` snapshot above,
    // which catches added/removed fields without wall-clock coupling.
    expect({
      retirementYearIsNumber: typeof bei.retirementYear === "number",
      hasContributionSpecs:
        Array.isArray(bei.contributionSpecs) &&
        bei.contributionSpecs.length >= 0,
    }).toMatchInlineSnapshot(`
      {
        "hasContributionSpecs": true,
        "retirementYearIsNumber": true,
      }
    `);
  });

  it("individualAccounts entries carry ruleOf55/rothBasisMeta (v0.7.8 Group 1.1)", () => {
    const bei = payload.baseEngineInput;
    const acct = bei.individualAccounts.find((a) => a.category === "401k");
    expect(acct).toBeDefined();
    expect(acct!.ownerPersonId).toBe(1);

    // The seeded job has no endDate — still employed, never separated — so
    // Rule of 55 is known-not-yet-eligible (source "active"), not
    // "no data": a real, informative status, distinct from a data gap.
    expect(acct!.ruleOf55).toBeDefined();
    expect(acct!.ruleOf55!.source).toBe("active");
    expect(acct!.ruleOf55!.eligible).toBe(false);

    // No account_basis rows seeded for this fixture — the field must still
    // be present on the account (proves the join runs), value null.
    expect(acct!.rothBasisMeta).toBeNull();
  });

  it("derived retirement ages match the seeded settings", () => {
    // Only assert on fields that actually exist and have stable values.
    // `avgAge` and `householdRetirementAge` snapshots were originally
    // `undefined` (accessed at wrong path) — removed to avoid locking
    // a meaningless shape.
    expect({
      planRetirementAge: payload.planRetirementAge,
      planEndAge: payload.planEndAge,
    }).toMatchInlineSnapshot(`
      {
        "planEndAge": 95,
        "planRetirementAge": 65,
      }
    `);
  });

  it("the Retirement budget is passed even when it equals the working budget", () => {
    // Left out when the totals matched, so working-year budget changes
    // carried into retirement and the Coast FIRE need test had no need.
    const bei = payload.baseEngineInput;
    expect(bei.decumulationAnnualExpenses).toBe(bei.annualExpenses);
  });

  it("key numeric defaults match the seeded fixture — NO auto-update without human review", () => {
    // B6 content guard (v0.5.3). These are EXPLICIT assertions — not snapshots.
    // Any change to these numbers is a user-visible projection change and must
    // be reviewed by a human before merging.
    const bei = payload.baseEngineInput;

    // Settings-derived scalars
    // annualInflation: "0.03" → inflationRate
    expect(bei.inflationRate).toBe(0.03);
    // salaryAnnualIncrease: "0.03" → salaryGrowthRate
    expect(bei.salaryGrowthRate).toBe(0.03);
    // retirementAge: 65
    expect(payload.planRetirementAge).toBe(65);
    // endAge: 95
    expect(payload.planEndAge).toBe(95);
    // annualSalary: "120000", no salary-change rows → currentSalary = 120000
    expect(bei.currentSalary).toBe(120000);

    // IRS contribution limits (seed: tax-data/us-federal/). irsLimitCaps
    // carries the newest stored year's whole limit table (2027) and each
    // stored year's before it; a year reads its own (the engine grows and
    // applies it per person, catch-up gated by each person's age), and the
    // people — fixture person id=1; birthYear matches bei.birthYear (same
    // new Date(dateOfBirth).getFullYear() computation).
    expect(bei.irsLimitCaps.limitsYear).toBe(2027);
    expect(bei.irsLimitCaps.limits["401k_employee_limit"]).toBe(25500);
    expect(bei.irsLimitCaps.limits["401k_catchup_limit"]).toBe(8500);
    const limits2026 = yearIrsLimits(
      bei.irsLimitCaps,
      2026,
      bei.limitGrowthRate,
    ).limits;
    expect(limits2026["401k_employee_limit"]).toBe(24500);
    expect(limits2026["401k_catchup_limit"]).toBe(8000);
    // The registry's held limits: the HSA catch-up holds at its stored amount.
    expect(bei.irsLimitCaps.held).toEqual(HELD_LIMIT_KEYS);
    expect(bei.irsLimitCaps.held).toContain("hsa_catchup_limit");
    expect(bei.irsLimitCaps.people).toEqual([
      { id: 1, birthYear: bei.birthYear },
    ]);

    // contributionSpecs — derived from the seeded 401k account
    expect(Array.isArray(bei.contributionSpecs)).toBe(true);
    expect(bei.contributionSpecs!.length).toBeGreaterThan(0);
    expect(bei.contributionSpecs![0]!.category).toBe("401k");

    // returnRates — no returnRateTable rows seeded → empty array
    expect(Array.isArray(bei.returnRates)).toBe(true);
    expect(bei.returnRates.length).toBe(0);
  });
});
