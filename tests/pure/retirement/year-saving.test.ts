import { describe, expect, it } from "vitest";
import { yearSaving } from "@/lib/pure/retirement/year-saving";
import type { EngineYearProjection } from "@/lib/pure/engine/types";

/** A year row with just the fields yearSaving reads. */
const row = (fields: Record<string, unknown>) =>
  // eslint-disable-next-line no-restricted-syntax -- a fixture with just the fields the reader reads
  fields as unknown as EngineYearProjection;

describe("yearSaving", () => {
  it("a working year saves its employee and employer money through the year", () => {
    expect(
      yearSaving(
        row({
          phase: "accumulation",
          totalEmployee: 9_000,
          totalEmployer: 1_000,
        }),
      ),
    ).toEqual({ split: false, yearly: 10_000, atStart: 0 });
  });

  it("a part working year reads its money at its yearly rate", () => {
    expect(
      yearSaving(
        row({
          phase: "accumulation",
          totalEmployee: 4_000,
          totalEmployer: 500,
          proRateFraction: 0.75,
        }),
      ),
    ).toEqual({ split: false, yearly: 6_000, atStart: 0 });
  });

  it("a split retirement year saves its work months' money at its start", () => {
    expect(
      yearSaving(
        row({
          phase: "decumulation",
          workShare: 0.25,
          workContributions: { employee: 2_500, employer: 500 },
        }),
      ),
    ).toEqual({ split: true, yearly: 0, atStart: 3_000 });
  });

  it("a retirement year with no work months saves none", () => {
    expect(yearSaving(row({ phase: "decumulation" }))).toBeNull();
  });
});
