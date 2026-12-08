import { describe, expect, it } from "vitest";
import {
  droppedExtrasWarnings,
  isSameMonth,
} from "@/lib/pure/debts/mortgage-extras";

const entry = (date: string) => ({
  month: 1,
  date: new Date(date),
  payment: 0,
  principal: 0,
  interest: 0,
  extraPayment: 0,
  balance: 0,
});
const result = (loanId: number, name: string, dates: string[]) => ({
  loanId,
  name,
  amortizationSchedule: dates.map(entry),
});

describe("isSameMonth", () => {
  it("compares the UTC year and month", () => {
    expect(
      isSameMonth(new Date("2024-03-01T12:00:00Z"), new Date("2024-03-31")),
    ).toBe(true);
    expect(
      isSameMonth(new Date("2024-03-31T23:00:00Z"), new Date("2024-04-01")),
    ).toBe(false);
  });
});

describe("droppedExtrasWarnings", () => {
  const schedule = result(1, "Home", ["2024-01-01", "2024-02-01"]);

  it("names each loan's extras that land in a month with no payment", () => {
    const extras = [
      { loanId: 1, date: new Date("2023-12-15"), amount: 100 },
      { loanId: 1, date: new Date("2024-02-15"), amount: 100 },
      { loanId: 1, date: new Date("2024-05-15"), amount: 100 },
      { loanId: 2, date: new Date("2020-01-15"), amount: 100 },
    ];
    expect(droppedExtrasWarnings(extras, [schedule])).toEqual([
      expect.stringContaining("Home: 2 extra payments"),
    ]);
  });

  it("ignores a refused (non-positive) amount", () => {
    const extras = [{ loanId: 1, date: new Date("2023-12-15"), amount: -5 }];
    expect(droppedExtrasWarnings(extras, [schedule])).toEqual([]);
  });
});
