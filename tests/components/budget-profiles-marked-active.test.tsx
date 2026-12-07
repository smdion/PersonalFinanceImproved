/**
 * Two budget profiles stored as active: the budget page's profile list names
 * them and the one Ledgr reads, and says nothing while only one is.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { resetTrpcMock } from "./trpc-mock";
import { budgetProfilesMarkedActiveNote } from "@/lib/config/display-labels";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { BudgetProfileSidebar } from "@/components/budget/budget-profile-sidebar";
import type { BudgetProfileListEntry } from "@/components/budget/types";

beforeEach(() => resetTrpcMock());

const entry = (
  id: number,
  name: string,
  isActive: boolean,
  alsoMarkedActive?: true,
): BudgetProfileListEntry =>
  ({
    id,
    name,
    isActive,
    ...(alsoMarkedActive && { alsoMarkedActive }),
    columnLabels: ["Lean"],
    columnMonths: null,
    columnCount: 1,
    annualTotal: 0,
  }) as never;

function renderSidebar(profiles: BudgetProfileListEntry[]) {
  render(
    <BudgetProfileSidebar
      profiles={profiles}
      displayProfileId={1}
      canEdit={false}
      onRename={vi.fn()}
      apiService={null}
      apiLink={undefined}
      onSelectProfile={vi.fn()}
      onCreateProfile={vi.fn()}
      onSetActiveProfile={vi.fn()}
      onDeleteProfile={vi.fn()}
      onCloneProfile={vi.fn()}
    />,
  );
}

describe("BudgetProfileSidebar, profiles marked active", () => {
  it("names every profile stored as active and the one Ledgr reads", () => {
    renderSidebar([
      entry(1, "Main", true),
      entry(2, "Lean Year", false, true),
      entry(3, "Spare", false),
    ]);
    const note = budgetProfilesMarkedActiveNote("Main", ["Lean Year"]);
    expect(note).toBe(
      'Budget profiles "Main" and "Lean Year" are each marked active. Ledgr reads "Main", the one listed first. Make one profile active to clear this.',
    );
    expect(screen.getByText(note)).toBeTruthy();
  });

  it("says nothing while one profile is active", () => {
    renderSidebar([entry(1, "Main", true), entry(2, "Lean Year", false)]);
    expect(screen.queryByText(/marked active/)).toBeNull();
  });
});
