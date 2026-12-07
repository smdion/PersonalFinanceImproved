/* eslint-disable no-restricted-syntax -- partial fixtures cast to Drizzle row types */
import "../../../../routers/setup-mocks";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  resolvePhaseExpenses,
  typedBudgets,
} from "@/server/services/projection/engine-payload/budget-expenses";
import {
  GONE_RETIREMENT_BUDGET_PROFILE_NOTE,
  pastTypedBudgetNote,
} from "@/lib/config/display-labels";

// The lines' own amounts, recording which items were resolved.
const resolveLinked = vi.hoisted(() =>
  vi.fn(async (_dated: unknown, list: { amounts: unknown }[]) =>
    list.map((i) => ({ ...i, contribStatus: null })),
  ),
);
vi.mock("@/server/services/budget/linked-items", () => ({
  resolveLinkedBudgetItemAmounts: resolveLinked,
}));
beforeEach(() => {
  resolveLinked.mockClear();
});

type Profiles = Parameters<typeof resolvePhaseExpenses>[1]["allBudgetProfiles"];
type Items = Parameters<typeof resolvePhaseExpenses>[1]["allBudgetItems"];

const profiles = [
  { id: 1, isActive: true, columnLabels: ["Base"], columnMonths: null },
  { id: 2, isActive: false, columnLabels: ["Base"], columnMonths: null },
] as unknown as Profiles;
const items = [
  { id: 1, profileId: 1, amounts: [1000], contributionAccountId: null },
  { id: 2, profileId: 2, amounts: [5000], contributionAccountId: null },
  { id: 3, profileId: 1, amounts: [200], contributionAccountId: 7 },
] as unknown as Items;

/** A Retirement Profile whose Retirement budget is the Budget Profile given. */
const retiringOn = (budgetProfileId: number) =>
  ({
    retirementBudgetProfileId: budgetProfileId,
    retirementBudgetColumn: null,
    retirementBudgetAmount: null,
  }) as unknown as Parameters<
    typeof resolvePhaseExpenses
  >[1]["retirementProfile"];

const run = (
  opts: Omit<Parameters<typeof resolvePhaseExpenses>[1]["opts"], "asOf">,
  retirementBudgetProfileId?: number,
) =>
  resolvePhaseExpenses({} as never, {
    allBudgetProfiles: profiles,
    allBudgetItems: items,
    globalActiveCol: 0,
    retirementProfile:
      retirementBudgetProfileId === undefined
        ? undefined
        : retiringOn(retirementBudgetProfileId),
    opts: { ...opts, asOf: new Date() },
  });

describe("resolvePhaseExpenses with a budget profile id that no longer exists", () => {
  it("falls back to the active profile instead of $0, for both phases", async () => {
    const r = await run({ accumulationBudgetProfileId: 999 }, 999);
    expect(r.accProfile?.id).toBe(1);
    expect(r.decProfile?.id).toBe(1);
    expect(r.accumulationExpenses).toBeGreaterThan(0);
    expect(r.decumulationExpenses).toBe(r.accumulationExpenses);
  });

  it("still honors an id that exists", async () => {
    const r = await run({}, 2);
    expect(r.decProfile?.id).toBe(2);
    expect(r.decumulationExpenses).toBeGreaterThan(r.accumulationExpenses);
    expect(r.notes).toEqual([]);
  });

  it("says the Retirement budget's Budget Profile is gone", async () => {
    const r = await run({}, 999);
    expect(r.notes).toEqual([GONE_RETIREMENT_BUDGET_PROFILE_NOTE]);
  });

  it("reads a gone pick's column as none chosen: today's Budget column", async () => {
    const r = await resolvePhaseExpenses({} as never, {
      allBudgetProfiles: [
        { id: 1, isActive: true, columnLabels: ["Low", "High"] },
      ] as unknown as Profiles,
      allBudgetItems: [
        { id: 1, profileId: 1, amounts: [1000, 3000] },
      ] as unknown as Items,
      globalActiveCol: 0,
      retirementProfile: {
        retirementBudgetProfileId: 999,
        retirementBudgetColumn: 1,
        retirementBudgetAmount: null,
      } as unknown as Parameters<
        typeof resolvePhaseExpenses
      >[1]["retirementProfile"],
      opts: { asOf: new Date() },
    });
    expect(r.decCol).toBe(0);
    expect(r.decumulationExpenses).toBe(r.accumulationExpenses);
  });

  it("says nothing of a gone pick when an amount is typed", async () => {
    const r = await resolvePhaseExpenses({} as never, {
      allBudgetProfiles: profiles,
      allBudgetItems: items,
      globalActiveCol: 0,
      retirementProfile: {
        retirementBudgetProfileId: 999,
        retirementBudgetColumn: null,
        retirementBudgetAmount: "40000",
      } as unknown as Parameters<
        typeof resolvePhaseExpenses
      >[1]["retirementProfile"],
      opts: { asOf: new Date() },
    });
    expect(r.notes).toEqual([]);
  });
});

describe("resolvePhaseExpenses with a typed $0", () => {
  it("reads a typed $0 Retirement budget as typed, not as today's Budget", async () => {
    const r = await resolvePhaseExpenses({} as never, {
      allBudgetProfiles: profiles,
      allBudgetItems: items,
      globalActiveCol: 0,
      retirementProfile: {
        retirementBudgetProfileId: null,
        retirementBudgetColumn: null,
        retirementBudgetAmount: "0",
      } as unknown as Parameters<
        typeof resolvePhaseExpenses
      >[1]["retirementProfile"],
      opts: { asOf: new Date() },
    });
    expect(r.decumulationExpenses).toBe(0);
    // Only the accumulation budget's lines are resolved.
    expect(resolveLinked).toHaveBeenCalledTimes(1);
    expect(r.decumulationTyped).toBe(true);
  });

  it("reads a typed $0 accumulation budget as typed, with no contribution lines", async () => {
    const r = await run({ accumulationExpenseOverride: 0 });
    expect(r.accumulationExpenses).toBe(0);
    expect(r.accumulationContributionLines).toBe(0);
    expect(r.accumulationTyped).toBe(true);
  });

  it("reads no typed amount as untyped", async () => {
    const r = await run({});
    expect(r.accumulationContributionLines).toBe(2400);
    expect(resolveLinked).toHaveBeenCalledTimes(2);
    expect(r.accumulationTyped).toBe(false);
    expect(r.decumulationTyped).toBe(false);
  });
});

describe("typedBudgets", () => {
  type Rows = Parameters<typeof typedBudgets>[0];
  const rows = (years: number[], profileId = 1) =>
    years.map((projectionYear) => ({
      profileId,
      projectionYear,
      overrideMonthlyBudget: "4000",
      notes: null,
    })) as unknown as Rows;

  it("names the active profile's years before the first year in order, in one note", () => {
    const typed = typedBudgets(
      [...rows([2026, 2024, 2021]), ...rows([2019], 2)],
      1,
      2026,
    );
    expect(typed.notes).toEqual([pastTypedBudgetNote([2021, 2024], 2026)]);
    expect(typed.dbBudgetOverrides.map((o) => o.year)).toEqual([
      2026, 2024, 2021,
    ]);
  });

  it("says nothing when no typed year is before the first year", () => {
    expect(typedBudgets(rows([2026, 2030]), 1, 2026).notes).toEqual([]);
    expect(typedBudgets(rows([]), 1, 2026).notes).toEqual([]);
  });
});
