/**
 * Live contributions for a job that ended after its last posted
 * contribution. Invented household: Dana earns $90,000 and is matched 50%
 * of up to 6% in her 401(k); the feed's last contribution posted Sep 30,
 * the job ended Oct 15, and the request is on Nov 8. The months through
 * the last posted day are judged with the job held on that day, the IRS
 * limits' cap included.
 */
import "../../../routers/setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import {
  seedPerson,
  seedJob,
  seedPerformanceAccount,
  seedContributionProfile,
} from "../../../routers/setup";
import { createTestCaller } from "../../../routers/setup-app";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { loadContributionMix } from "@/server/services/contributions/contribution-mix";
import {
  loadLiveContributions,
  toPaceInput,
} from "@/server/services/investments/live-contributions";

const REQUEST = new Date(2026, 10, 8, 12);
const LAST_POSTED = new Date("2026-09-30T12:00:00Z");

/** Dana's household with her 401(k) at `percent` of pay (or `percent` dollars by `method`),
 *  and four biweekly contributions of `perCheck` posted through Sep 30. */
async function seedDana(
  percent: string,
  perCheck: string,
  endDate: string | null = "2026-10-15",
  method = "percent_of_salary",
) {
  const ctx = await createTestCaller();
  const { db } = ctx;
  const dana = await seedPerson(db, "Dana", "1985-04-01");
  const jobId = seedJob(db, dana, {
    annualSalary: "90000",
    startDate: "2020-01-06",
    endDate,
  });
  const perfId = seedPerformanceAccount(db, {
    ownerPersonId: dana,
    institution: "Example Bank",
    accountType: "401k",
    accountLabel: "401(k)",
  });
  const accountId = db
    .insert(sqliteSchema.contributionAccounts)
    .values({
      personId: dana,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "percent_of_contribution",
      employerMatchValue: "50",
      employerMatchRate: "0.5",
      employerMaxMatchPct: "0.06",
      isActive: true,
      performanceAccountId: perfId,
    })
    .returning({ id: sqliteSchema.contributionAccounts.id })
    .get().id;
  const profileId = seedContributionProfile(db, {
    name: "Dana's setup",
    contributionActiveFields: {
      contributionAccounts: {
        [String(accountId)]: {
          contributionMethod: method,
          contributionValue: percent,
        },
      },
      deductions: {},
    },
  });
  db.insert(sqliteSchema.appSettings)
    .values({ key: SK_ACTIVE_CONTRIB_PROFILE_ID, value: profileId })
    .onConflictDoUpdate({
      target: sqliteSchema.appSettings.key,
      set: { value: profileId },
    })
    .run();
  db.insert(sqliteSchema.accountPerformance)
    .values({
      year: 2026,
      institution: "Example Bank",
      accountLabel: "401(k)",
      ownerPersonId: dana,
      beginningBalance: "50000",
      totalContributions: "0",
      employerContributions: "0",
      yearlyGainLoss: "0",
      endingBalance: "50000",
      parentCategory: "Retirement",
      performanceAccountId: perfId,
    })
    .run();
  const feed = db
    .insert(sqliteSchema.simplefinAccounts)
    .values({
      externalAccountId: "dana-401k",
      orgName: "Example Bank",
      accountName: "401(k)",
      lastBalance: "58000",
      linkedPerformanceAccountId: perfId,
    })
    .returning()
    .get().id;
  const days = ["2026-08-21", "2026-09-04", "2026-09-18", "2026-09-30"];
  for (const [i, posted] of days.entries())
    db.insert(sqliteSchema.investmentTransactions)
      .values({
        simplefinAccountId: feed,
        externalId: `c${i}`,
        posted,
        amount: perCheck,
        description: "CONTRIBUTION",
        pending: false,
      })
      .run();
  return { ctx, perfId };
}

/** Every figure the live-contributions path gives Dana's account. */
async function figures(seeded: Awaited<ReturnType<typeof seedDana>>) {
  const { ctx, perfId } = seeded;
  const then = (await loadContributionMix(ctx.db as never, LAST_POSTED)).get(
    perfId,
  )!;
  const live = (await loadLiveContributions(ctx.db as never, REQUEST)).find(
    (c) => c.performanceAccountId === perfId,
  )!;
  const savings = await ctx.caller.investments.computeSavingsThisYear();
  return { then, live, pace: toPaceInput(live), savings };
}

// The cap is judged with the job held on the posted day (owner N5). Its
// checks, Mondays from Jan 5 (the start date walked biweekly): 19 paid by
// Sep 30, one left (Oct 5) before Oct 15, so a year's money with the match
// has one 26th left (jobChecksLeft, the engine's year-0 share).
describe.each([
  {
    percent: "6",
    perCheck: "207.69",
    employee: 5400,
    remaining: 311.54,
    perContribution: 311.54,
    pending: 830.76,
    yearEnd: 1142.3,
  },
  {
    // 30% of pay: a year of checks is 27,000, but the job ends Oct 15, so this year's checks
    // stay under the 24,500 limit and the rate isn't cut.
    percent: "30",
    perCheck: "1038.46",
    employee: 27000,
    remaining: 1142.31,
    perContribution: 1142.31,
    pending: 4153.84,
    yearEnd: 5296.15,
  },
])("Dana at $percent% of pay", (expected) => {
  let seeded: Awaited<ReturnType<typeof seedDana>>;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: REQUEST });
    seeded = await seedDana(expected.percent, expected.perCheck);
  }, 60_000);

  afterAll(() => {
    seeded.ctx.cleanup();
    vi.useRealTimers();
  });

  it("judges the months through the last posted day with the job held then", async () => {
    const { then, live, pace, savings } = await figures(seeded);
    // The setup on Sep 30, a year at its rate, capped on this year's checks; the
    // match is 50% of up to 6% of $90,000.
    expect(then.employeePreTax).toBeCloseTo(expected.employee, 2);
    expect(then.employer).toBeCloseTo(2700, 2);
    expect(then.remainingThisYear).toBeCloseTo(expected.remaining, 2);
    expect(then.perContribution).toBeCloseTo(expected.perContribution, 2);
    expect(live).toMatchObject({
      recorded: { employee: 0, employer: 0 },
      pending: { employee: expected.pending, employer: 0 },
      unposted: { employee: expected.remaining, employer: 0 },
      latestContributionDay: "2026-09-30",
      plan: { yearly: 0, remaining: 0 },
    });
    expect(pace).toMatchObject({
      pending: expected.pending,
      unposted: expected.remaining,
    });
    expect(savings.accounts[0]).toMatchObject({
      saved: expected.pending,
      unposted: expected.remaining,
      yearEnd: expected.yearEnd,
      status: "no_plan",
    });
  });
});

/** Dana's live 401(k), and her setup's year left, when it's Dec 31, 2026 at `hour` in zone `tz`. */
async function liveOnDec31In(
  seeded: Awaited<ReturnType<typeof seedDana>>,
  tz: string,
  hour: number,
) {
  const zone = process.env.TZ;
  process.env.TZ = tz;
  try {
    const request = new Date(2026, 11, 31, hour);
    vi.useFakeTimers({ toFake: ["Date"], now: request });
    const db = seeded.ctx.db as never;
    const live = (await loadLiveContributions(db, request)).find(
      (c) => c.performanceAccountId === seeded.perfId,
    )!;
    const mix = (await loadContributionMix(db, request)).get(seeded.perfId)!;
    return { live, mixLeft: mix.remainingThisYear };
  } finally {
    vi.useRealTimers();
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
}

// Dec 31 is still this year in every zone, from UTC-12 to UTC+14, all day (noon UTC on that
// day is Jan 1 from UTC+12 on; 8 pm in New York is Jan 1 in UTC). Dana's job goes on, so the
// year's last check (Dec 21) or month is in.
describe.each([
  // 6% of $90,000, and the 50% match on it.
  { method: "percent_of_salary", value: "6", yearly: 8100 },
  // $400 a month, and the 50% match on it.
  { method: "fixed_monthly", value: "400", yearly: 7200 },
])("Dana on Dec 31 at $value by $method, her job going on", (input) => {
  let seeded: Awaited<ReturnType<typeof seedDana>>;

  beforeAll(async () => {
    seeded = await seedDana(input.value, "207.69", null, input.method);
  }, 60_000);

  afterAll(() => seeded.ctx.cleanup());

  it("reads this year's plan, all of it in, in every zone", async () => {
    const utc = await liveOnDec31In(seeded, "UTC", 15);
    expect(utc.live.plan).toEqual({ yearly: input.yearly, remaining: 0 });
    expect(utc.mixLeft).toBe(0);
    for (const tz of [
      "America/Chicago",
      "America/New_York",
      "Pacific/Auckland",
      "Pacific/Kiritimati",
    ])
      for (const hour of [9, 20])
        expect(await liveOnDec31In(seeded, tz, hour)).toEqual(utc);
  });
});
