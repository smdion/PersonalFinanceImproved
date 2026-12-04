/**
 * A tax year picked on the Paycheck page is a Paycheck/Taxes what-if: the
 * Taxes page reads it, and the Household Income card (and every other reader
 * of its summary) always reads the as-of year.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  useHouseholdIncomeSummary,
  useTaxesPageSummary,
} from "@/lib/hooks/use-household-income-summary";
import { useRothIra } from "@/lib/hooks/use-roth-ira";
import { SK_PAYCHECK_TAX_YEAR } from "@/lib/constants/settings-keys";
import { queryCalls, resetTrpcMock, setQuery } from "../components/trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));
vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin", name: "T", permissions: [] }),
  hasPermission: () => true,
}));

/** The tax year each call to paycheck.computeSummary asked for. */
const askedYears = () =>
  queryCalls("paycheck.computeSummary").map(
    (input) =>
      (input as { taxYearOverride?: number } | undefined)?.taxYearOverride,
  );

beforeEach(() => {
  localStorage.clear();
  resetTrpcMock();
  setQuery("settings.appSettings.list", [
    { key: SK_PAYCHECK_TAX_YEAR, value: 2027 },
  ]);
});

describe("the Paycheck page's picked tax year", () => {
  it("the Household Income summary reads the as-of year, not the pick", () => {
    renderHook(() => useHouseholdIncomeSummary());
    expect(askedYears().length).toBeGreaterThan(0);
    expect(askedYears().every((year) => year === undefined)).toBe(true);
  });

  it("the Taxes page reads the pick", () => {
    renderHook(() => useTaxesPageSummary());
    expect(askedYears().at(-1)).toBe(2027);
  });

  it("the Roth IRA check reads the year of the summary it is given", () => {
    setQuery(
      "paycheck.computeSummary",
      (input: { taxYearOverride?: number } | undefined) => ({
        taxYear: input?.taxYearOverride ?? 2026,
      }),
    );
    const rothYears = () =>
      queryCalls("investments.getRothIraInputs").map(
        (input) => (input as { taxYear: number }).taxYear,
      );
    renderHook(() => useRothIra(useTaxesPageSummary()));
    expect(rothYears().at(-1)).toBe(2027);
    renderHook(() => useRothIra(useHouseholdIncomeSummary()));
    expect(rothYears().at(-1)).toBe(2026);
  });
});
