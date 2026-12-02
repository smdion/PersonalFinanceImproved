/**
 * basis-below-zero.tsx: the note a basis form row shows beside a saved
 * figure below zero (Performance's bulk basis form).
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { BelowZeroNote } from "@/components/performance/basis-below-zero";
import { BulkBasisGroups } from "@/app/(dashboard)/tax-buckets/tax-buckets-bulk-groups";

describe("BelowZeroNote", () => {
  it("names the saved figure below zero", () => {
    render(<BelowZeroNote below={{ conversionBasis: -250 }} />);
    expect(screen.getByRole("note").textContent).toBe(
      "Saved conversion basis -$250.00 is below zero, so it counts as $0 and the projection marks this basis estimated. Enter the real figure and save.",
    );
  });

  it("shows nothing for a row with no figure below zero", () => {
    render(<BelowZeroNote />);
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("sits under the Tax Buckets bulk form's row that holds one, beside its figure as saved", () => {
    const row = {
      performanceAccountId: 7,
      ownerPersonId: 1,
      year: 2026,
      displayName: "Roth IRA",
      ownerName: "Sam",
      taxTypeLabel: "Roth IRA",
      contributionBasis: "-500",
      conversionBasis: "3000",
      latestConversionYear: "2024",
      belowZero: { contributionBasis: -500 },
    };
    render(
      <BulkBasisGroups
        groups={new Map([["Sam", [row]]])}
        updateRow={() => {}}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain(
      "Saved contribution basis -$500.00 is below zero",
    );
    expect(screen.getByDisplayValue("-500")).toBeTruthy();
  });
});
