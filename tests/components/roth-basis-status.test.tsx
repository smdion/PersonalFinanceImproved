/**
 * RothBasisStatus (tax-buckets/roth-basis-status.tsx): the stored row's
 * status, and a note naming each saved figure below zero, which counts as $0.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RothBasisStatus } from "@/app/(dashboard)/tax-buckets/roth-basis-status";

const meta = {
  year: 2026,
  contributionBasis: 0,
  conversionBasis: 3000,
  latestConversionYear: 2024,
  conversionLayers: [{ year: 2024, amount: 3000 }],
  isSeeded: false,
  updatedAt: "2026-03-01T12:00:00.000Z",
};

describe("RothBasisStatus", () => {
  it("names a saved figure below zero and says it counts as $0", () => {
    render(
      <RothBasisStatus
        meta={{ ...meta, belowZero: { contributionBasis: -500 } }}
      />,
    );
    expect(screen.getByRole("note").textContent).toBe(
      "Saved contribution basis -$500.00 is below zero, so it counts as $0 and the projection marks this basis estimated. Enter the real figure and save.",
    );
    expect(screen.getByText("updated 2026-03-01 for 2026")).toBeTruthy();
  });

  it("names both figures when both are below zero", () => {
    render(
      <RothBasisStatus
        meta={{
          ...meta,
          belowZero: { contributionBasis: -1, conversionBasis: -2.5 },
        }}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain(
      "contribution basis -$1.00 and conversion basis -$2.50 are below zero, so they count as $0",
    );
  });

  it("shows no note for a row with no figure below zero", () => {
    render(<RothBasisStatus meta={{ ...meta, isSeeded: true }} />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(
      screen.getByText("carried forward from 2025, not yet reviewed for 2026"),
    ).toBeTruthy();
  });
});
