/**
 * Smoke test for the Liabilities page (v0.10.4 commit 5a): the totals, the
 * active loan and other debts render, and a what-if scenario sends
 * mortgage.mortgageWhatIfScenarios.create.
 */
// The page mounted on a seeded baseline household, its queries answered by
// the router (tests/baseline/screen-mount.tsx); mutations are recorded by
// trpc-mock, not run.
import "../routers/setup-mocks";
import "../baseline/mocks";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { seededPage } from "../baseline/screen-mount";
import { mutationCalls } from "./trpc-mock";
import { formatCurrency } from "@/lib/utils/format";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../baseline/screen-mount")).screenTrpc(
    (await import("./trpc-mock")).trpc,
  ),
}));

const page = seededPage(
  "e2e-b",
  async () =>
    (await import("@/app/(dashboard)/liabilities/liabilities-content"))
      .LiabilitiesContent,
);

describe("Liabilities page", () => {
  it("shows the totals, the active loan and other debts", async () => {
    await page.mount();
    expect(screen.getByRole("heading", { name: "Liabilities" })).toBeTruthy();
    expect(screen.getByText("Total Liabilities")).toBeTruthy();
    expect(screen.getAllByText("$456,396.14").length).toBeGreaterThan(0);
    expect(screen.getByText("Other debts")).toBeTruthy();
  });

  it("adds a what-if scenario", async () => {
    await page.mount();
    fireEvent.click(screen.getByRole("button", { name: "+ Add scenario" }));
    fireEvent.change(screen.getByPlaceholderText("Label (e.g. +$200/mo)"), {
      target: { value: "+$300/mo" },
    });
    fireEvent.change(screen.getByPlaceholderText("Extra $/mo"), {
      target: { value: "300" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(mutationCalls("mortgage.mortgageWhatIfScenarios.create")).toEqual([
      {
        label: "+$300/mo",
        extraMonthlyPrincipal: "300",
        extraOneTimePayment: "0",
        sortOrder: 1,
      },
    ]);
  });

  it("with only inactive loans, says none is active and shows the historical loans", async () => {
    const { caller } = page.household();
    for (const loan of await caller.mortgage.mortgageLoans.list())
      await caller.mortgage.mortgageLoans.update({
        ...loan,
        isActive: false,
        paidOffDate: "2023-06-30",
      });
    page.fresh();
    await page.mount();
    expect(screen.getByText(/No active mortgage loan\./)).toBeTruthy();
    expect(screen.queryByText(/No mortgage loans configured/)).toBeNull();
    expect(screen.getByText("Historical Loans")).toBeTruthy();
  });

  it("shows no Refinance Impact for a paid-off loan that wasn't refinanced", async () => {
    const { caller } = page.household();
    await caller.mortgage.mortgageLoans.create({
      name: "Old Loan",
      isActive: false,
      interestRate: "0.05",
      termYears: 30,
      originalLoanAmount: "150000",
      firstPaymentDate: "2010-01-01",
      principalAndInterest: "805.23",
      propertyValuePurchase: "180000",
      paidOffDate: "2015-06-30",
    } as never);
    page.fresh();
    await page.mount();
    expect(screen.getByText("Historical Loans")).toBeTruthy();
    expect(screen.queryByText(/Compares the full refinance chain/)).toBeNull();
  });

  it("totals Net Worth's mortgage balance when an active loan is not owed yet", async () => {
    const { caller } = page.household();
    await caller.mortgage.mortgageLoans.create({
      name: "Next Loan",
      isActive: true,
      interestRate: "0.05",
      termYears: 30,
      originalLoanAmount: "200000",
      firstPaymentDate: "2030-01-01",
      principalAndInterest: "1073.64",
      propertyValuePurchase: "250000",
    } as never);
    const { current } = await caller.assets.computeSummary({});
    page.fresh();
    await page.mount();
    const card = (title: string) =>
      screen.getByRole("heading", { name: title }).closest(".rounded-lg")!
        .textContent;
    expect(card("Mortgage Balance")).toContain(
      formatCurrency(current.mortgageBalance),
    );
  });
});
