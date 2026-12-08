/**
 * Smoke test for the House page (v0.10.4 commit 5a): home value, mortgage
 * summary and improvements render, and adding an improvement sends
 * assets.addHomeImprovement.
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
import { eq } from "drizzle-orm";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../baseline/screen-mount")).screenTrpc(
    (await import("./trpc-mock")).trpc,
  ),
}));

const page = seededPage(
  "e2e-b",
  async () =>
    (await import("@/app/(dashboard)/house/house-content")).HouseContent,
);

describe("House page", () => {
  it("shows the home value, the mortgage summary and improvements", async () => {
    await page.mount();
    expect(screen.getByRole("heading", { name: "House" })).toBeTruthy();
    expect(screen.getByText("$680,000.00")).toBeTruthy();
    expect(screen.getByText("Mortgage Summary")).toBeTruthy();
    expect(screen.getByText("No home improvements recorded.")).toBeTruthy();
  });

  it("adds a home improvement", async () => {
    await page.mount();
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    fireEvent.change(screen.getByPlaceholderText("Description"), {
      target: { value: "New windows" },
    });
    fireEvent.change(screen.getByPlaceholderText("Cost"), {
      target: { value: "12000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(mutationCalls("assets.addHomeImprovement")).toEqual([
      { year: 2026, description: "New windows", cost: 12000 },
    ]);
  });

  it("saves an edited property tax row under its own loan, and names the loan", async () => {
    const { caller } = page.household();
    const paidOff = await caller.mortgage.mortgageLoans.create({
      name: "Paid-Off Loan",
      isActive: false,
      paidOffDate: "2019-06-01",
      interestRate: "0.05",
      termYears: 30,
      originalLoanAmount: "200000",
      firstPaymentDate: "2010-01-01",
      principalAndInterest: "1073.64",
      propertyValuePurchase: "250000",
    } as never);
    await caller.assets.upsertPropertyTax({
      loanId: paidOff!.id,
      year: 2018,
      taxAmount: 3000,
    });
    page.fresh();
    await page.mount();
    fireEvent.click(screen.getByTitle("Unlock to edit"));
    fireEvent.click(screen.getByText("$3,000.00"));
    fireEvent.change(screen.getByLabelText("Tax Amount"), {
      target: { value: "3100" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(mutationCalls("assets.upsertPropertyTax")).toEqual([
      {
        loanId: paidOff!.id,
        year: 2018,
        assessedValue: null,
        taxAmount: 3100,
        note: null,
      },
    ]);
    expect(screen.getByText("2018 · Paid-Off Loan")).toBeTruthy();
  });

  it("shows Net Worth's mortgage balance and equity when two loans are owed", async () => {
    const { caller } = page.household();
    await caller.mortgage.mortgageLoans.create({
      name: "Second Loan",
      isActive: true,
      interestRate: "0.05",
      termYears: 30,
      originalLoanAmount: "200000",
      firstPaymentDate: "2020-01-01",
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
    expect(card("Equity")).toContain(formatCurrency(current.houseEquity));
  });

  it("leaves the active loan's calculated balance to the Mortgage Summary, off the total's card", async () => {
    const { caller, db } = page.household();
    const schema = await import("@/lib/db/schema-sqlite");
    const { activeLoanId } = await caller.mortgage.computeActiveSummary();
    const loan = db
      .select()
      .from(schema.mortgageLoans)
      .all()
      .find((l) => l.id === activeLoanId)!;
    db.update(schema.mortgageLoans)
      .set({ apiBalance: "123456.78", apiBalanceDate: "2026-01-01" })
      .where(eq(schema.mortgageLoans.id, loan.id))
      .run();
    const { activeLoanResult } = await caller.mortgage.computeActiveSummary();
    page.fresh();
    await page.mount();
    const card = (title: string | RegExp) =>
      screen.getByRole("heading", { name: title }).closest(".rounded-lg")!
        .textContent;
    expect(card("Mortgage Balance")).not.toContain("Calculated");
    expect(card(/^Mortgage Summary/)).toContain(
      `Calculated: ${formatCurrency(activeLoanResult!.calculatedBalance!)}`,
    );
  });
});
