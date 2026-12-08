/**
 * The earliest-move search cache: one search per set of inputs, a changed input searches again,
 * and past its limit the oldest result goes.
 */
import "../../../helpers/setup-mocks";
import { describe, it, expect, vi } from "vitest";
import { cachedEarliestMove } from "@/server/services/projection/earliest-move-cache";

const found = (year: number) => ({
  earliestRelocateYear: year,
  earliestRelocateAge: 40,
  recommendedPortfolioToRelocate: 250_000,
});

describe("cachedEarliestMove", () => {
  it("runs the search once per set of inputs, and again when an input changes", () => {
    const search = vi.fn(() => found(2030));
    const inputs = {
      relocationAnnualExpenses: 48_000,
      asOfDate: new Date(2026, 0, 5),
    };
    expect(cachedEarliestMove(inputs, search)).toEqual(found(2030));
    expect(cachedEarliestMove({ ...inputs }, search)).toEqual(found(2030));
    expect(search).toHaveBeenCalledTimes(1);
    cachedEarliestMove({ ...inputs, relocationAnnualExpenses: 48_001 }, search);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("drops the oldest result past 64", () => {
    const search = vi.fn(() => found(2031));
    for (let i = 0; i < 65; i++)
      cachedEarliestMove({ evictionCase: i }, search);
    expect(search).toHaveBeenCalledTimes(65);
    cachedEarliestMove({ evictionCase: 64 }, search);
    expect(search).toHaveBeenCalledTimes(65);
    cachedEarliestMove({ evictionCase: 0 }, search);
    expect(search).toHaveBeenCalledTimes(66);
  });
});
