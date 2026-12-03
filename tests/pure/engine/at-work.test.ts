/** A year's pay with the people away taken out: each one's own per person; a household-run
 *  salary is $0 when anyone with working years is away. */
import { describe, expect, it } from "vitest";
import { payAtWork } from "@/lib/pure/engine/projection-year-handlers/at-work";
import { household } from "../fixtures/two-person-household";

const ctx = (
  hasPerPersonSalary: boolean,
  workingYearsByPerson: Record<
    number,
    { start: number | null; end: number | null }
  >,
  perPersonSalaryOverrides = new Map<number, Map<number, number>>(),
) => ({
  input: household([]),
  hasPerPersonSalary,
  workingYearsByPerson,
  perPersonSalaryOverrides,
});
const byPerson = new Map([
  [1, 60_000],
  [2, 40_000],
]);

describe("payAtWork", () => {
  it("everyone at work keeps the whole pay", () => {
    expect(payAtWork(ctx(true, {}), 2027, 100_000, byPerson)).toEqual({
      salary: 100_000,
      byPerson,
      away: [],
      nobodyAtWork: false,
    });
  });

  it("per person, the one away loses their own pay only", () => {
    const pay = payAtWork(
      ctx(true, { 2: { start: null, end: 2026 } }),
      2027,
      100_000,
      byPerson,
    );
    expect(pay.salary).toBe(60_000);
    expect(pay.byPerson.get(2)).toBe(0);
    expect(pay.away).toEqual([2]);
    expect(pay.nobodyAtWork).toBe(false);
  });

  it("a household-run salary is $0 when its earner is away", () => {
    const pay = payAtWork(
      ctx(false, { 1: { start: null, end: 2026 } }),
      2027,
      100_000,
      new Map(),
    );
    expect(pay.salary).toBe(0);
    expect(pay.nobodyAtWork).toBe(true);
  });

  it("an override above $0 outside the working years means at work", () => {
    const pay = payAtWork(
      ctx(
        true,
        { 2: { start: null, end: 2026 } },
        new Map([[2027, new Map([[2, 30_000]])]]),
      ),
      2027,
      100_000,
      byPerson,
    );
    expect(pay.away).toEqual([]);
  });
});
