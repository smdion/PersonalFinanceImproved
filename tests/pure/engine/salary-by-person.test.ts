/** Whose salary a working year's is (salaryByPersonOf). */
import { describe, it, expect } from "vitest";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { salaryByPersonOf } from "@/lib/pure/engine/projection-year-handlers/salary-by-person";

const ctx = (hasPerPersonSalary: boolean, salaryPersonId?: number) => ({
  hasPerPersonSalary,
  input: { salaryPersonId } as ProjectionInput,
});

describe("salaryByPersonOf", () => {
  it("states each per-person earner's salary, to the cent", () => {
    const own = new Map([
      [1, 90000.004],
      [2, 60000],
    ]);
    expect(salaryByPersonOf(ctx(true, 2), 150000, own)).toEqual({
      1: 90000,
      2: 60000,
    });
  });

  it("states a household salary as its named earner's", () => {
    expect(salaryByPersonOf(ctx(false, 2), 60000.004, new Map())).toEqual({
      2: 60000,
    });
  });

  it("states none when the input names no one", () => {
    expect(salaryByPersonOf(ctx(false), 60000, new Map())).toBeUndefined();
  });
});
