/* eslint-disable no-restricted-syntax -- as unknown as casts required to build minimal engine-year fixtures without satisfying every unrelated field of the full engine types */
/**
 * Tests for useProjectionDerived — the memoized derived-data layer of the
 * projection card (person filtering, visible columns, deflation, milestone
 * filtering, FI cache write-back). Uses real @/lib/config/account-types (as
 * other pure/derived-data tests in this repo do) and hand-rolled engine year
 * fixtures rather than the full calculator fixtures, since only a subset of
 * fields is read by this hook.
 */
import { describe, it, expect } from "vitest";
import type { AccountCategory } from "@/lib/config/account-types";
import { renderHook } from "@testing-library/react";
import type {
  EngineYearProjection,
  EngineAccumulationYear,
  EngineDecumulationYear,
} from "@/lib/pure/engine/types";
import { accountBalancesFromTaxBuckets } from "../../pure/fixtures/tax-bucket-split";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";
import { withSliceTotals } from "../../fixtures/year-slices";
import { contributionTaxTypeTotals } from "@/components/retirement-projection/table/projection-table-accum-row.model";
import type { UseProjectionStateProps } from "@/components/retirement-projection/use-projection-state.types";
import type { ProjectionFormState } from "@/components/retirement-projection/use-projection-form-state";
import type { ProjectionQueries } from "@/components/retirement-projection/use-projection-queries";

async function importHook() {
  const mod =
    await import("@/components/retirement-projection/use-projection-derived");
  return mod.useProjectionDerived;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeIndividualAccount(
  overrides: Partial<{
    name: string;
    category: AccountCategory;
    taxType: string;
    parentCategory: string;
    balance: number;
    contribution: number;
    employerMatch: number;
    growth: number;
    ownerPersonId: number;
    ownerName: string;
    rampContribution: number;
  }> = {},
) {
  const part = {
    name: "401k A",
    category: "401k" as AccountCategory,
    taxType: "preTax",
    parentCategory: "Retirement",
    balance: 10000,
    contribution: 1000,
    employerMatch: 100,
    growth: 500,
    ownerPersonId: 1,
    ownerName: "Alice",
    ...overrides,
  };
  return {
    ...part,
    accountKey: accountIdKeyOf({ ...part, performanceAccountId: 1 }),
  };
}

function makeAccumYear(
  overrides: Partial<EngineAccumulationYear> = {},
): EngineAccumulationYear {
  const buckets = {
    preTax: 10000,
    taxFree: 0,
    hsa: 0,
    afterTax: 0,
    afterTaxBasis: 0,
  };
  return withSliceTotals({
    year: 2026,
    age: 40,
    phase: "accumulation",
    projectedSalary: 100000,
    projectedExpenses: 50000,
    hasSalaryOverride: false,
    hasBudgetOverride: false,
    proRateFraction: null,
    targetContribution: 10000,
    config: { contributionRate: 0.1 } as EngineAccumulationYear["config"],
    slots: [],
    totalEmployee: 1000,
    totalEmployer: 100,
    totalRoth: 0,
    totalTraditional: 1000,
    rateCeilingScale: null,
    overflowToBrokerage: 0,
    brokerageRampContribution: 0,
    totalTaxAdvSpace: 23000,
    brokerageGoalWithdrawals: [],
    allAccountsBalance: 10000,
    balanceByTaxType: buckets,
    balanceByAccount: accountBalancesFromTaxBuckets(buckets),
    individualAccountBalances: [makeIndividualAccount()],
    returnRate: 0.07,
    annualizedReturnRate: 0.07,
    warnings: [],
    ...overrides,
  } as EngineAccumulationYear);
}

function makeDecumYear(
  overrides: Partial<EngineDecumulationYear> = {},
): EngineDecumulationYear {
  const buckets = {
    preTax: 5000,
    taxFree: 0,
    hsa: 0,
    afterTax: 0,
    afterTaxBasis: 0,
  };
  return withSliceTotals({
    year: 2060,
    age: 65,
    phase: "decumulation",
    projectedExpenses: 40000,
    hasBudgetOverride: false,
    brokerageContribution: 0,
    brokerageRampContribution: 0,
    targetWithdrawal: 4000,
    allAccountsBalance: 5000,
    balanceByTaxType: buckets,
    balanceByAccount: accountBalancesFromTaxBuckets(buckets),
    individualAccountBalances: [
      makeIndividualAccount({
        name: "401k A",
        balance: 5000,
        contribution: 0,
        employerMatch: 0,
        growth: 0,
      }),
    ],
    returnRate: 0.05,
    annualizedReturnRate: 0.05,
    warnings: [],
    ...overrides,
  } as unknown as EngineDecumulationYear);
}

function makeEngineData(
  years: EngineYearProjection[],
  overrides: Partial<Record<string, unknown>> = {},
) {
  return {
    result: { projectionByYear: years },
    combinedSalary: 150000,
    people: [
      { id: 1, name: "Alice", birthYear: 1986 },
      { id: 2, name: "Bob", birthYear: 1988 },
    ],
    realDefaults: {},
    dbSalaryOverrides: [
      { personId: 1, year: 2027, salary: 110000 },
      { personId: 2, year: 2027, salary: 90000 },
    ],
    dbBudgetOverrides: [],
    primaryPersonId: 1,
    salaryByPerson: { 1: 100000, 2: 90000 },
    settings: { withdrawalRate: "0.04", retirementAge: 65 },
    annualExpenses: 90000,
    decumulationExpenses: 80000,
    budgetProfileSummaries: [],
    contributionSpecs: [],
    accountBreakdownByCategory: {
      "401k": [
        { name: "401k A", ownerPersonId: 1, parentCategory: "Retirement" },
      ],
    },
    ...overrides,
  };
}

function makeQueries(
  overrides: Partial<Record<string, unknown>> = {},
): ProjectionQueries {
  return {
    engineQuery: {
      data: undefined,
      isLoading: false,
      isFetching: false,
    },
    contributionProfilesQuery: { data: undefined },
    salaryProfilesQuery: { data: undefined },
    coastFireSimulationResult: undefined,
    ...overrides,
  } as unknown as ProjectionQueries;
}

function makeForm(
  overrides: Partial<Record<string, unknown>> = {},
): ProjectionFormState {
  return {
    accumOverrides: [],
    decumOverrides: [],
    dollarMode: "nominal",
    showAllYears: false,
    personFilter: "all",
    isPersonFiltered: false,
    projectionView: "baseline",
    ...overrides,
  } as unknown as ProjectionFormState;
}

function makeProps(
  overrides: Partial<UseProjectionStateProps> = {},
): UseProjectionStateProps {
  return {
    withdrawalRate: 0.04,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("useProjectionDerived", () => {
  it("returns rawResult/result as null when there is no engine data", async () => {
    const useProjectionDerived = await importHook();
    const { result } = renderHook(() =>
      useProjectionDerived(makeForm(), makeQueries(), makeProps()),
    );
    expect(result.current.rawResult).toBeNull();
    expect(result.current.result).toBeNull();
  });

  it("passes through engineQuery.data.result when no parentCategoryFilter is set", async () => {
    const useProjectionDerived = await importHook();
    const years = [makeAccumYear()];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.result?.projectionByYear).toHaveLength(1);
    expect(result.current.combinedSalary).toBe(150000);
  });

  it("swaps rawResult to the Coast FIRE MC deterministic projection when projectionView is coastFire", async () => {
    const useProjectionDerived = await importHook();
    const baselineYears = [makeAccumYear({ year: 2026 })];
    const coastYears = [makeAccumYear({ year: 2099 })];
    const engineData = makeEngineData(baselineYears);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ projectionView: "coastFire" }),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
          // The hook now reads the ALREADY-selected `activeAltMcResult` off
          // queries (computed once in use-projection-queries.ts, generalized
          // 2026-08-28 to also cover the Rate-Seeded scenario alongside
          // Coast FIRE) instead of re-deriving it from
          // `coastFireSimulationResult`/`coastFireTodaySimulationResult` itself (code
          // review, 2026-08-27 — that re-derivation used to happen
          // independently in 3 places). Set all three so this mock matches
          // what the real hook would have produced for the view
          // "coastFire".
          coastFireSimulationResult: {
            deterministicProjection: { projectionByYear: coastYears },
          },
          activeCoastFireSimulationResult: {
            deterministicProjection: { projectionByYear: coastYears },
          },
          activeAltMcResult: {
            deterministicProjection: { projectionByYear: coastYears },
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.rawResult?.projectionByYear[0]?.year).toBe(2099);
  });

  it("filters individualAccountBalances by parentCategoryFilter when set", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({
        individualAccountBalances: [
          makeIndividualAccount({ parentCategory: "Retirement" }),
          makeIndividualAccount({
            name: "Brokerage A",
            category: "brokerage",
            taxType: "afterTax",
            parentCategory: "Portfolio",
          }),
        ],
      }),
    ];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps({ parentCategoryFilter: "Retirement" }),
      ),
    );
    const filteredYear = result.current.result?.projectionByYear[0];
    expect(filteredYear?.individualAccountBalances).toHaveLength(1);
    expect(filteredYear?.individualAccountBalances[0]?.category).toBe("401k");
  });

  describe("the overflow column on a parent's view", () => {
    const brokerageSlot = (employeeContrib: number) =>
      ({
        category: "brokerage",
        employeeContrib,
        employerMatch: 0,
        rothContrib: 0,
        traditionalContrib: 0,
      }) as unknown as EngineAccumulationYear["slots"][number];
    async function columnsOf(year: EngineAccumulationYear) {
      const useProjectionDerived = await importHook();
      const { result } = renderHook(() =>
        useProjectionDerived(
          makeForm(),
          makeQueries({
            engineQuery: {
              data: makeEngineData([year]),
              isLoading: false,
              isFetching: false,
            },
          }),
          makeProps({ parentCategoryFilter: "Retirement" }),
        ),
      );
      return result.current.visibleColumns.contributionCats;
    }

    it("shows on a plan with no accounts entered when the Retirement slot holds money", async () => {
      const year = {
        ...makeAccumYear({
          individualAccountBalances: [],
          slots: [brokerageSlot(5000)],
        }),
        sliceTotals: [
          {
            category: "brokerage",
            taxType: "afterTax",
            parentCategory: "Retirement",
            balance: 5000,
            costBasis: 5000,
            contribution: 5000,
            employerMatch: 0,
            growth: 0,
            withdrawal: 0,
          },
        ],
      } as EngineAccumulationYear;
      expect(await columnsOf(year)).toContain("brokerage");
    });

    it("hides when the ramp is all a held Retirement brokerage gets (its cells leave the ramp out)", async () => {
      const year = makeAccumYear({
        individualAccountBalances: [
          makeIndividualAccount({
            name: "Retirement Brokerage",
            category: "brokerage",
            taxType: "afterTax",
            balance: 1000,
            contribution: 1000,
            employerMatch: 0,
            growth: 0,
            rampContribution: 1000,
          }),
        ],
        slots: [brokerageSlot(0)],
      });
      expect(await columnsOf(year)).not.toContain("brokerage");
    });
  });

  it("shows a tax type's withdrawal column by the parts drawn, so an HSA draw mirrored into its slot's traditional field shows HSA, not Pre-Tax", async () => {
    const useProjectionDerived = await importHook();
    const year = makeDecumYear({
      individualAccountBalances: [
        {
          ...makeIndividualAccount({
            name: "HSA",
            category: "hsa",
            taxType: "hsa",
            balance: 2000,
            contribution: 0,
            employerMatch: 0,
            growth: 0,
          }),
          draw: { withdrawal: 3000 } as IndividualAccountYearBalance["draw"],
        },
      ],
      slots: [
        {
          category: "hsa",
          withdrawal: 3000,
          traditionalWithdrawal: 3000,
          rothWithdrawal: 0,
        },
      ] as unknown as EngineDecumulationYear["slots"],
    });
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries({
          engineQuery: {
            data: makeEngineData([year]),
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    const taxTypes = result.current.visibleColumns.contributionTaxTypes;
    expect(taxTypes.has("hsa")).toBe(true);
    expect(taxTypes.has("preTax")).toBe(false);
  });

  it("filters dbSalaryOverrides to the active personFilter when isPersonFiltered", async () => {
    const useProjectionDerived = await importHook();
    const years = [makeAccumYear()];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ personFilter: 2, isPersonFiltered: true }),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.dbSalaryOverrides).toHaveLength(1);
    expect(result.current.dbSalaryOverrides?.[0]?.personId).toBe(2);
    expect(result.current.salaryOverridePersonId).toBe(2);
  });

  it("getPersonYearTotals returns null when not person-filtered", async () => {
    const useProjectionDerived = await importHook();
    const years = [makeAccumYear()];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.getPersonYearTotals(years[0]!)).toBeNull();
  });

  it("getPersonYearTotals sums the filtered person's balance", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({
        individualAccountBalances: [
          makeIndividualAccount({
            ownerPersonId: 1,
            balance: 10000,
            contribution: 1000,
            employerMatch: 100,
            growth: 500,
          }),
          makeIndividualAccount({
            ownerPersonId: 2,
            balance: 5000,
            contribution: 500,
            employerMatch: 50,
            growth: 250,
          }),
        ],
      }),
    ];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ personFilter: 1, isPersonFiltered: true }),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    const totals = result.current.getPersonYearTotals(years[0]!);
    expect(totals).not.toBeNull();
    expect(totals!.balance).toBe(10000);
  });

  it("getPersonYearTotals leaves the brokerage ramp out of a person's saving, as the household view does", async () => {
    // A held Portfolio brokerage gets $5,000 from its slot and the $1,000
    // ramp; the part's contribution carries both.
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({
        individualAccountBalances: [
          makeIndividualAccount({
            name: "Portfolio Brokerage",
            category: "brokerage",
            taxType: "afterTax",
            parentCategory: "Portfolio",
            ownerPersonId: 1,
            balance: 6000,
            contribution: 6000,
            employerMatch: 0,
            growth: 0,
            rampContribution: 1000,
          }),
        ],
      }),
    ];
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ personFilter: 1, isPersonFiltered: true }),
        makeQueries({
          engineQuery: {
            data: makeEngineData(years),
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    const totals = result.current.getPersonYearTotals(years[0]!);
    expect(totals!.byCategoryContribution.brokerage!.employee).toBe(5000);
    // The tooltip's per-type lines agree with that total.
    const lines = contributionTaxTypeTotals(
      years[0]!,
      totals,
      years[0]!.individualAccountBalances,
      (v) => v,
    );
    expect(lines.map((l) => l.amount)).toEqual([5000]);
  });

  it("personDepletionInfo finds the first decumulation year where the filtered person's balance hits zero", async () => {
    const useProjectionDerived = await importHook();
    const years: EngineYearProjection[] = [
      makeDecumYear({
        year: 2060,
        age: 65,
        individualAccountBalances: [
          makeIndividualAccount({ ownerPersonId: 1, balance: 1000 }),
        ],
      }),
      makeDecumYear({
        year: 2061,
        age: 66,
        individualAccountBalances: [
          makeIndividualAccount({ ownerPersonId: 1, balance: 0 }),
        ],
      }),
    ];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ personFilter: 1, isPersonFiltered: true }),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.personDepletionInfo).toEqual({ year: 2061, age: 66 });
  });

  it("agesInYear gives each person their own age; derive from the people list", async () => {
    const useProjectionDerived = await importHook();
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries(),
        makeProps({
          people: [
            { id: 1, name: "Alice", birthYear: 1980 },
            { id: 2, name: "Bob", birthYear: 1990 },
          ],
        }),
      ),
    );
    expect(result.current.agesInYear(2025)).toEqual([
      { name: "Alice", age: 45 },
      { name: "Bob", age: 35 },
    ]);
  });

  it("agesInYear is empty when there are no people", async () => {
    const useProjectionDerived = await importHook();
    const { result } = renderHook(() =>
      useProjectionDerived(makeForm(), makeQueries(), makeProps()),
    );
    expect(result.current.agesInYear(2025)).toEqual([]);
  });

  it("getFilteredYears returns all years unchanged when showAllYears is true", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({ year: 2026, age: 40 }),
      makeAccumYear({ year: 2027, age: 41 }),
      makeAccumYear({ year: 2028, age: 42 }),
    ];
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ showAllYears: true }),
        makeQueries(),
        makeProps(),
      ),
    );
    expect(result.current.getFilteredYears(years)).toHaveLength(3);
  });

  it("getFilteredYears reduces to milestone years (first, last, phase change, every 5th age) when showAllYears is false", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({ year: 2026, age: 41 }),
      makeAccumYear({ year: 2027, age: 42 }),
      makeAccumYear({ year: 2028, age: 43 }),
      { ...makeDecumYear({ year: 2029, age: 44 }) },
    ];
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({ showAllYears: false }),
        makeQueries(),
        makeProps(),
      ),
    );
    const filtered = result.current.getFilteredYears(years);
    const filteredYears = filtered.map((y) => y.year);
    // First and last years are always included
    expect(filteredYears).toContain(2026);
    expect(filteredYears).toContain(2029);
    // Phase change from accumulation -> decumulation at 2029 is a milestone
    expect(filteredYears).toContain(2029);
  });

  it("getFilteredYears always includes years present in accumOverrides/decumOverrides", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({ year: 2026, age: 41 }),
      makeAccumYear({ year: 2027, age: 42 }),
      makeAccumYear({ year: 2028, age: 43 }),
    ];
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm({
          showAllYears: false,
          accumOverrides: [{ year: 2027, contributionRate: 0.3 }],
        }),
        makeQueries(),
        makeProps(),
      ),
    );
    const filteredYears = result.current
      .getFilteredYears(years)
      .map((y) => y.year);
    expect(filteredYears).toContain(2027);
  });

  it("individualAccountNames only includes retirement-parent accounts from the first year", async () => {
    const useProjectionDerived = await importHook();
    const years = [
      makeAccumYear({
        individualAccountBalances: [
          makeIndividualAccount({
            name: "401k A",
            parentCategory: "Retirement",
          }),
          makeIndividualAccount({
            name: "Brokerage A",
            category: "brokerage",
            parentCategory: "Portfolio",
          }),
        ],
      }),
    ];
    const engineData = makeEngineData(years);
    const { result } = renderHook(() =>
      useProjectionDerived(
        makeForm(),
        makeQueries({
          engineQuery: {
            data: engineData,
            isLoading: false,
            isFetching: false,
          },
        }),
        makeProps(),
      ),
    );
    expect(result.current.individualAccountNames).toEqual([
      {
        name: "401k A",
        category: "401k",
        side: "traditional",
        ownerName: "Alice",
        ownerPersonId: 1,
      },
    ]);
  });
});
