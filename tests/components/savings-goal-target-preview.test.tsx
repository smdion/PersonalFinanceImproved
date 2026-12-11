/**
 * The Savings page's push previews read a linked fund's current goal target
 * from the budget app's last sync. A fund whose category that list lacks
 * (gone from the budget app, or never synced) is flagged, never read as $0.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { PushPreviewModal } from "@/components/ui/push-preview-modal";
import {
  syncedGoalTarget,
  writesMonthlyTarget,
} from "@/components/savings/goal-target-preview";

describe("syncedGoalTarget", () => {
  it("reads a listed category's goal target", () => {
    expect(syncedGoalTarget({ goalTarget: 250 })).toEqual({
      currentYnab: 250,
    });
  });

  it("reads a listed category with no goal as a target of none", () => {
    expect(syncedGoalTarget({ goalTarget: null })).toEqual({
      currentYnab: 0,
    });
  });

  it("flags a fund whose category the last sync doesn't list", () => {
    expect(syncedGoalTarget(undefined)).toEqual({
      currentYnab: 0,
      currentReason: "notListed",
    });
  });
});

describe("writesMonthlyTarget: the push-all preview lists every write the push makes", () => {
  const writes = (amount: number, goalTarget?: number | null) =>
    writesMonthlyTarget(
      amount,
      syncedGoalTarget(goalTarget === undefined ? undefined : { goalTarget }),
    );

  it("lists an amount to set", () => {
    expect(writes(100, null)).toBe(true);
  });

  it("lists a target cleared to $0", () => {
    expect(writes(0, 300)).toBe(true);
  });

  it("lists a fund at $0 whose category the last sync doesn't list", () => {
    expect(writes(0)).toBe(true);
  });

  it("leaves out a fund at $0 whose category has no target", () => {
    expect(writes(0, null)).toBe(false);
  });
});

describe.each(["YNAB", "Actual"])(
  "a push preview to %s for a fund whose category is gone",
  (destinationLabel) => {
    it("says the category isn't in the last sync, never $0", () => {
      render(
        <PushPreviewModal
          title={`Push to ${destinationLabel}`}
          items={[
            {
              name: "Japan Trip",
              field: "Monthly Goal Target",
              newValue: 300,
              ...syncedGoalTarget(undefined),
            },
          ]}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
          direction="push"
          destinationLabel={destinationLabel}
        />,
      );
      const row = screen.getByText("Japan Trip").closest("tr")!;
      expect(within(row).getByText("not in last sync")).toBeInTheDocument();
      expect(row).not.toHaveTextContent("$0");
    });
  },
);
