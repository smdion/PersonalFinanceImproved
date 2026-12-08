/**
 * Simulation glide path editor rows: Apply sends each typed percent as a
 * decimal; a cleared cell is no edit (the stored allocation stays), never 0%.
 */
import { describe, it, expect } from "vitest";
import { appliedGlidePath } from "@/components/retirement-projection/simulation/glide-path-draft";

const stored = [{ age: 40, allocations: { 1: 0.6, 2: 0.4 } }];

describe("appliedGlidePath", () => {
  it("sends typed percents as decimals, a typed 0 included", () => {
    expect(
      appliedGlidePath(
        [{ age: 40, allocations: { 1: "100", 2: "0" } }],
        stored,
      ),
    ).toEqual([{ age: 40, allocations: { 1: 1, 2: 0 } }]);
  });

  it("keeps the stored allocation for a cleared cell, never 0%", () => {
    expect(
      appliedGlidePath([{ age: 40, allocations: { 1: "70", 2: "" } }], stored),
    ).toEqual([{ age: 40, allocations: { 1: 0.7, 2: 0.4 } }]);
  });

  it("leaves out a cleared cell with no stored allocation", () => {
    expect(
      appliedGlidePath([{ age: 70, allocations: { 1: "50", 2: "" } }], stored),
    ).toEqual([{ age: 70, allocations: { 1: 0.5 } }]);
  });
});
