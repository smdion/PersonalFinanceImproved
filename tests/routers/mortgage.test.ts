/**
 * Mortgage router integration tests.
 *
 * Tests the computeActiveSummary query with empty and populated data.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestCaller, viewerSession } from "./setup";
import * as schema from "@/lib/db/schema-sqlite";

describe("mortgage router", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("computeActiveSummary", () => {
    it("returns empty results when no loans exist", async () => {
      const result = await caller.mortgage.computeActiveSummary();
      expect(result.loans).toEqual([]);
      expect(result.whatIfScenarios).toEqual([]);
      expect(result.result).toBeDefined();
    });

    it("result has expected structure", async () => {
      const result = await caller.mortgage.computeActiveSummary();
      expect(result).toHaveProperty("loans");
      expect(result).toHaveProperty("result");
      expect(result).toHaveProperty("whatIfScenarios");
    });
  });

  describe("an inactive loan with no payoff date and no refinance", () => {
    it("stays out of the balance, with a note naming it on Liabilities and Net Worth", async () => {
      const ctx = await createTestCaller();
      try {
        ctx.db
          .insert(schema.mortgageLoans)
          .values({
            name: "Old loan",
            isActive: false,
            principalAndInterest: "1500",
            interestRate: "0.065",
            termYears: 30,
            originalLoanAmount: "300000",
            firstPaymentDate: "2018-01-01",
            propertyValuePurchase: "400000",
          })
          .run();
        const liabilities = await ctx.caller.mortgage.computeActiveSummary();
        const netWorth = await ctx.caller.netWorth.computeSummary();
        for (const warnings of [
          liabilities.result.warnings,
          netWorth.result.warnings,
        ]) {
          expect(warnings).toHaveLength(1);
          expect(warnings[0]).toContain("Old loan");
          expect(warnings[0]).toContain("payoff date");
        }
        expect(netWorth.mortgageBalance).toBe(0);
      } finally {
        ctx.cleanup();
      }
    });
  });

  describe("auth", () => {
    it("viewer can read mortgage data", async () => {
      const { caller: viewerCaller, cleanup: viewerCleanup } =
        await createTestCaller(viewerSession);
      try {
        const result = await viewerCaller.mortgage.computeActiveSummary();
        expect(result).toBeDefined();
      } finally {
        viewerCleanup();
      }
    });
  });
});
