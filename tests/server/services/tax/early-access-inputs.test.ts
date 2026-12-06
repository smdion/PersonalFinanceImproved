/**
 * `earlyAccessInputs` (server/services/tax/early-access-inputs.ts): the one
 * row mapping Tax Buckets and the engine payload both feed to
 * computeTaxBucketAnalysis (RULES § Single Computation Path; census row 25).
 * Guards the cross-path rule: both read the same job links (inactive ones
 * kept, as Rule of 55's evidence) and each pair's current Roth basis row.
 */
import { afterEach, describe, it, expect } from "vitest";
import { earlyAccessInputs } from "@/server/services/tax/early-access-inputs";
import { computeTaxBucketAnalysis } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import {
  computeTaxBucketBreakdown,
  type TaxBucketSnapshotAccount,
} from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import {
  addConversionBasis,
  drawFromBasis,
  initRothBasisState,
  isBasisUncertain,
  recapturedConversions,
} from "@/lib/pure/accounts/roth-basis-tracking";
import { basisByClockOf } from "@/lib/pure/accounts/early-access";

const updatedAt = new Date("2026-03-01T12:00:00Z");
const basisRow = (id: number, year: number, isFinalized: boolean) => ({
  id,
  performanceAccountId: 7,
  ownerPersonId: 1,
  year,
  contributionBasis: `${year - 2000}000.50`,
  conversionBasis: "0",
  latestConversionYear: null,
  isFinalized,
  isSeeded: !isFinalized,
  updatedAt,
});

const out = earlyAccessInputs({
  jobs: [
    { id: 1, endDate: "2025-06-30", isSpeculative: false },
    { id: 2, endDate: null, isSpeculative: true },
  ],
  jobLinkRows: [
    { performanceAccountId: 7, jobId: 1 },
    { performanceAccountId: 8, jobId: 2 },
    { performanceAccountId: null, jobId: 1 },
    { performanceAccountId: 9, jobId: null },
  ],
  accountBasisRows: [basisRow(1, 2025, true), basisRow(2, 2026, false)],
  perfAccounts: [
    {
      id: 7,
      accountType: "401k",
      ownerPersonId: 1,
      isActive: false,
      separationDate: "2025-06-30",
      accountLabel: "Old plan",
      displayName: null,
      institution: "Fidelity",
    },
  ],
});

describe("earlyAccessInputs", () => {
  it("keeps every complete job link, the ended job's end date and the speculative flag", () => {
    expect(out.jobLinks).toEqual([
      {
        performanceAccountId: 7,
        endDate: new Date("2025-06-30T00:00:00"),
        isSpeculative: false,
      },
      { performanceAccountId: 8, endDate: null, isSpeculative: true },
    ]);
  });

  it("takes each pair's current Roth basis row: its latest non-finalized year", () => {
    expect(out.rothBasisRows).toEqual([
      {
        performanceAccountId: 7,
        ownerPersonId: 1,
        year: 2026,
        contributionBasis: 26000.5,
        conversionBasis: 0,
        latestConversionYear: null,
        conversionLayers: [],
        isSeeded: true,
        updatedAt,
      },
    ]);
  });

  it("maps each account with its numbers parsed and its dates as dates", () => {
    expect(out.performanceAccounts).toEqual([
      {
        id: 7,
        accountType: "401k",
        ownerPersonId: 1,
        isActive: false,
        separationDate: new Date("2025-06-30T00:00:00"),
        accountLabel: "Old plan",
        displayName: null,
        institution: "Fidelity",
      },
    ]);
  });
});

// A stored Roth basis figure below zero reads as 0 at this one read, so the
// draw's tax split, the 10% recapture and the Tax Buckets slices agree.
describe("earlyAccessInputs → a stored Roth basis figure below zero", () => {
  const people = [{ id: 1, name: "Sam", birthYear: 1976 }];
  const rothIraEntry = (contributionBasis: string, conversionBasis: string) => {
    const inputs = earlyAccessInputs({
      jobs: [],
      jobLinkRows: [],
      accountBasisRows: [
        {
          id: 1,
          performanceAccountId: 7,
          ownerPersonId: 1,
          year: 2026,
          contributionBasis,
          conversionBasis,
          latestConversionYear: 2024,
          isFinalized: false,
          isSeeded: false,
          updatedAt,
        },
      ],
      perfAccounts: [
        {
          id: 7,
          accountType: "ira",
          ownerPersonId: 1,
          isActive: true,
          separationDate: null,
          accountLabel: "Sam Roth IRA",
          displayName: null,
          institution: "Vanguard",
        },
      ],
    });
    const account: TaxBucketSnapshotAccount = {
      portfolioAccountId: 1,
      institution: "Vanguard",
      taxType: "taxFree",
      accountType: "ira",
      subType: null,
      label: null,
      parentCategory: "Retirement",
      amount: 20_000,
      ownerPersonId: 1,
      performanceAccountId: 7,
      displayName: null,
      accountLabel: "Sam Roth IRA",
    };
    const [entry] = computeTaxBucketAnalysis({
      breakdown: computeTaxBucketBreakdown({ accounts: [account] }, people, []),
      ...inputs,
      people,
      currentDate: new Date(2026, 5, 1),
    });
    return entry!;
  };

  it("a negative conversion basis: a 1,000 draw at 50 is all contribution basis, no taxable growth, no recapture", () => {
    const entry = rothIraEntry("5000", "-500");
    expect(entry.rothBasisMeta).toMatchObject({
      contributionBasis: 5000,
      conversionBasis: 0,
      belowZero: { conversionBasis: -500 },
    });
    const state = initRothBasisState(entry.rothBasisMeta, 2026);
    expect(isBasisUncertain(state)).toBe(true);
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 20_000,
      withdrawal: 1000,
    });
    expect(draw).toEqual({
      contributionDrawn: 1000,
      conversionDrawn: 0,
      growthDrawn: 0,
    });
    expect(recapturedConversions(1000, basisByClockOf(state, 2026))).toBe(0);
    expect(entry.slices.map((s) => [s.label, s.amount])).toEqual([
      ["Contribution basis", 5000],
      ["Growth", 15_000],
    ]);
  });

  it("a negative contribution basis with a stored and a projected conversion: the draw and the recapture take the same conversions", () => {
    const entry = rothIraEntry("-500", "3000");
    expect(entry.rothBasisMeta).toMatchObject({
      contributionBasis: 0,
      conversionBasis: 3000,
      belowZero: { contributionBasis: -500 },
    });
    const state = addConversionBasis(
      initRothBasisState(entry.rothBasisMeta, 2026),
      2027,
      2000,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 25_000,
      withdrawal: 4000,
    });
    expect(draw).toEqual({
      contributionDrawn: 0,
      conversionDrawn: 4000,
      growthDrawn: 0,
    });
    // At 52 in 2028 neither conversion's clock has run: all 4,000 is recaptured.
    expect(recapturedConversions(4000, basisByClockOf(state, 2028))).toBe(
      draw.conversionDrawn,
    );
    expect(entry.slices.map((s) => [s.label, s.amount])).toEqual([
      ["Contribution basis", 0],
      ["Conversion basis", 3000],
      ["Growth", 17_000],
    ]);
  });

  it("a row with no figure below zero carries no belowZero and stays certain", () => {
    const entry = rothIraEntry("5000", "500");
    expect(entry.rothBasisMeta).not.toHaveProperty("belowZero");
    expect(
      isBasisUncertain(initRothBasisState(entry.rothBasisMeta, 2026)),
    ).toBe(false);
  });
});

// A separation dated Jan 1 of the year Alex turns 55 (born 1987, 2042) is in
// that year where the household lives, east or west of UTC: Rule of 55 holds.
// Read back with UTC getters, Berlin's local midnight is Dec 31, 2041: age 54.
describe("earlyAccessInputs → Rule of 55: a Jan 1 separation stays in its year", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });
  it.each(["Europe/Berlin", "America/Chicago", "Pacific/Auckland"])(
    "a 2042-01-01 separation date and job end make Alex eligible, and a planned one is known (%s)",
    (tz) => {
      process.env.TZ = tz;
      const plan = (
        separationDate: string | null,
        endDate: string | null,
        currentDate = new Date(2050, 0, 1),
      ) => {
        const inputs = earlyAccessInputs({
          jobs: [{ id: 1, endDate, isSpeculative: false }],
          jobLinkRows: [{ performanceAccountId: 7, jobId: 1 }],
          accountBasisRows: [],
          perfAccounts: [
            {
              id: 7,
              accountType: "401k",
              ownerPersonId: 1,
              isActive: false,
              separationDate,
              accountLabel: "Old plan",
              displayName: null,
              institution: "Fidelity",
            },
          ],
        });
        const people = [{ id: 1, name: "Alex", birthYear: 1987 }];
        const account: TaxBucketSnapshotAccount = {
          portfolioAccountId: 1,
          institution: "Fidelity",
          taxType: "preTax",
          accountType: "401k",
          subType: null,
          label: null,
          parentCategory: "Retirement",
          amount: 100_000,
          ownerPersonId: 1,
          performanceAccountId: 7,
          displayName: null,
          accountLabel: "Old plan",
        };
        const [row] = computeTaxBucketAnalysis({
          breakdown: computeTaxBucketBreakdown(
            { accounts: [account] },
            people,
            [],
          ),
          ...inputs,
          people,
          currentDate,
        });
        return row!.ruleOf55;
      };
      const explicit = plan("2042-01-01", null);
      const derived = plan(null, "2042-01-01");
      expect([explicit?.separationYear, explicit?.eligible]).toEqual([
        2042,
        true,
      ]);
      expect([derived?.separationYear, derived?.eligible]).toEqual([
        2042,
        true,
      ]);
      // Still employed in 2030, the job's planned Jan 1 end is in 2042.
      const future = plan(null, "2042-01-01", new Date(2030, 0, 1));
      expect([future?.source, future?.knownFutureSeparationYear]).toEqual([
        "active",
        2042,
      ]);
    },
  );
});
