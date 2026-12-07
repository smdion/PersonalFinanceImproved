/** The Relocation tool's earliest safe move (relocation-earliest-move.ts), driven by a stub
 *  "does a move in this year still succeed" answer. */
import { describe, expect, it } from "vitest";
import { earliestSafeMove } from "@/server/services/projection/relocation-earliest-move";

// The current scenario's working years 2030-2039, ages 40-49; each year ends $10,000 higher.
const rows = Array.from({ length: 10 }, (_, i) => ({
  year: 2030 + i,
  age: 40 + i + 0.5,
  retirementBalance: 100000 + 10000 * i,
}));
const search = (viable: (moveYear: number) => boolean, isViableNow = false) =>
  earliestSafeMove(viable, rows, 900000, isViableNow, 2030, 40.5, {
    portfolioTotal: 95000,
  });

describe("earliestSafeMove", () => {
  it("is the first year whose move succeeds, when a later move can be worse", () => {
    // A move in 2032 keeps a sale's gain dated 2032; a move in 2033-2035 drops it and fails.
    const viable = (y: number) => y === 2032 || y >= 2036;
    expect(search(viable)).toEqual({
      earliestRelocateYear: 2032,
      earliestRelocateAge: 42,
      recommendedPortfolioToRelocate: 110000,
    });
  });

  it("finds an early year even when the last year's move fails", () => {
    expect(search((y) => y === 2031).earliestRelocateYear).toBe(2031);
  });

  it("no year works: no move year, and the portfolio needed is the FI target", () => {
    expect(search(() => false)).toEqual({
      earliestRelocateYear: null,
      earliestRelocateAge: null,
      recommendedPortfolioToRelocate: 900000,
    });
  });

  it("a first-year move needs today's portfolio", () => {
    expect(search((y) => y >= 2030).recommendedPortfolioToRelocate).toBe(95000);
  });

  it("viable now: the projection's first year and today's portfolio, with no search", () => {
    const asked: number[] = [];
    const found = search((y) => {
      asked.push(y);
      return true;
    }, true);
    expect(found).toEqual({
      earliestRelocateYear: 2030,
      earliestRelocateAge: 40,
      recommendedPortfolioToRelocate: 95000,
    });
    expect(asked).toEqual([]);
  });

  it("stops at the first year that works", () => {
    const asked: number[] = [];
    search((y) => {
      asked.push(y);
      return y >= 2033;
    });
    expect(asked).toEqual([2030, 2031, 2032, 2033]);
  });
});
