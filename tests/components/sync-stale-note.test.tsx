/**
 * A budget app link that names a deleted budget profile is said where the
 * link shows: the integrations panel's banner, and the budget page's badges
 * on the profile a sync writes instead (the active one), whose sync buttons
 * show.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { resetTrpcMock } from "./trpc-mock";
import {
  noSyncProfileNote,
  staleSyncLinkNote,
} from "@/lib/config/display-labels";
import { canTakeStep } from "@/lib/context/user-context";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));
const adminUser = { name: "Alex", role: "admin" as const, permissions: [] };
/** Can pull and push the budget, but choosing the sync profile is admin-only. */
const budgetUser = {
  name: "Sam",
  role: "viewer" as const,
  permissions: ["budget" as const, "sync" as const],
};
let currentUser: typeof adminUser | typeof budgetUser = adminUser;

vi.mock("@/lib/context/user-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/context/user-context")>()),
  useUser: () => currentUser,
}));

const asAdmin = canTakeStep(adminUser);
const budgetHolder = canTakeStep(budgetUser);
const STALE_SYNC_LINK_NOTE = staleSyncLinkNote(asAdmin);
const NO_SYNC_PROFILE_NOTE = noSyncProfileNote(asAdmin);

import { DriftBanner } from "@/components/settings/integrations/drift-banner";
import { BudgetProfileSidebar } from "@/components/budget/budget-profile-sidebar";
import type { BudgetProfileListEntry } from "@/components/budget/types";
import { BudgetSummaryBar } from "@/components/budget/budget-summary-bar";
import { BudgetPageContext } from "@/components/budget/budget-page-context";

beforeEach(() => {
  resetTrpcMock();
  currentUser = adminUser;
});

describe("DriftBanner", () => {
  const profile = (staleLink: boolean) =>
    ({
      availableProfiles: [{ id: 1, name: "Household", isActive: true }],
      linkedProfileId: null,
      staleLink,
      columnLabels: ["Lean"],
      linkedColumnIndex: 0,
    }) as never;

  it.each([true, false])(
    "says a link names a deleted profile only when it does (stale: %s)",
    (staleLink) => {
      render(
        <DriftBanner
          service="ynab"
          profile={profile(staleLink)}
          totalDrifted={0}
        />,
      );
      expect(screen.queryByText(STALE_SYNC_LINK_NOTE) !== null).toBe(staleLink);
    },
  );
});

describe("BudgetSummaryBar", () => {
  function renderBar(apiSyncedProfile: { id: number; stale: boolean } | null) {
    return render(
      <BudgetPageContext.Provider
        value={{
          profileId: 1,
          cols: ["Lean", "Full"],
          activeColumn: 0,
          apiService: "ynab",
          apiSyncedProfile,
          apiLinkedColumnIndex: 1,
          showApiColumn: false,
          canEdit: true,
          editMode: false,
          setEditMode: vi.fn(),
        }}
      >
        <BudgetSummaryBar
          profileDisplay={{
            profileName: "Main",
            activeProfileName: "Main",
            isViewingNonActive: false,
          }}
          columnDisplay={{
            isWeighted: false,
            columnMonths: null,
            allColumnResults: null,
            payrollBreakdowns: [],
            sinkingFunds: [],
          }}
          syncErrors={{ saveError: null, pullError: null, pushError: null }}
          syncActions={{
            isPulling: false,
            isPushing: false,
            onPullFromApi: vi.fn(),
            onOpenPushPreview: vi.fn(),
          }}
          unsavedCount={0}
          onToggleModeManager={vi.fn()}
          isSavingBatch={false}
        />
      </BudgetPageContext.Provider>,
    );
  }

  it("shows the sync buttons and an amber badge, saying why, on the profile a stale link syncs", () => {
    renderBar({ id: 1, stale: true });
    expect(screen.getByText("Push to YNAB")).toBeTruthy();
    expect(screen.getByText("Pull from YNAB")).toBeTruthy();
    expect(screen.getByTitle(STALE_SYNC_LINK_NOTE).textContent).toContain(
      "Full",
    );
  });

  it("shows no sync buttons on a profile another link syncs, and none with no link", () => {
    const other = renderBar({ id: 2, stale: false });
    expect(screen.queryByText("Push to YNAB")).toBeNull();
    expect(screen.getByText("Sync: linked to another profile")).toBeTruthy();
    other.unmount();
    renderBar(null);
    expect(screen.queryByText("Push to YNAB")).toBeNull();
    expect(screen.queryByText("Sync: linked to another profile")).toBeNull();
  });

  it("says no profile is chosen, and that sync uses the active one, with no link", () => {
    renderBar(null);
    expect(screen.getByTitle(NO_SYNC_PROFILE_NOTE).textContent).toBe(
      "Sync: no profile chosen (uses the active profile)",
    );
    expect(screen.queryByText("Push to YNAB")).toBeNull();
  });

  it("says nothing of a missing profile while a link is chosen", () => {
    renderBar({ id: 2, stale: false });
    expect(screen.queryByTitle(NO_SYNC_PROFILE_NOTE)).toBeNull();
  });

  it("tells a reader who can't choose the sync profile that an admin can", () => {
    currentUser = budgetUser;
    const stale = renderBar({ id: 1, stale: true });
    expect(
      screen.getByTitle(
        "The budget profile linked for sync no longer exists, so sync uses the active profile. An admin can choose a profile in Settings → Integrations.",
      ),
    ).toBeTruthy();
    stale.unmount();
    renderBar(null);
    expect(
      screen.getByTitle(
        "No budget profile is chosen for sync, so sync uses the active profile. An admin can choose a profile in Settings → Integrations.",
      ),
    ).toBeTruthy();
  });
});

describe("BudgetProfileSidebar", () => {
  const entry = (
    id: number,
    name: string,
    isActive: boolean,
  ): BudgetProfileListEntry =>
    ({
      id,
      name,
      isActive,
      columnLabels: ["Lean", "Full"],
      columnMonths: null,
      columnCount: 2,
      annualTotal: 0,
    }) as never;

  function renderSidebar(syncedProfile: { id: number; stale: boolean }) {
    render(
      <BudgetProfileSidebar
        profiles={[entry(1, "Main", true), entry(2, "Lean Year", false)]}
        displayProfileId={1}
        canEdit={false}
        onRename={vi.fn()}
        apiService="ynab"
        apiLink={{ syncedProfile, linkedColumnIndex: 1 }}
        onSelectProfile={vi.fn()}
        onCreateProfile={vi.fn()}
        onSetActiveProfile={vi.fn()}
        onDeleteProfile={vi.fn()}
        onCloneProfile={vi.fn()}
      />,
    );
  }

  it("marks the profile a sync writes, saying why, when the link names a deleted one", () => {
    renderSidebar({ id: 1, stale: true });
    const badges = screen.getAllByTitle(STALE_SYNC_LINK_NOTE);
    expect(badges).toHaveLength(1);
    expect(badges[0]!.textContent).toContain("Full");
  });

  it("marks the linked profile as before when the link names one", () => {
    renderSidebar({ id: 2, stale: false });
    expect(screen.queryAllByTitle(STALE_SYNC_LINK_NOTE)).toHaveLength(0);
    expect(screen.getByText(/→ Full/)).toBeTruthy();
  });

  it("tells a reader who can't choose the sync profile that an admin can", () => {
    currentUser = budgetUser;
    renderSidebar({ id: 1, stale: true });
    expect(
      screen.getAllByTitle(staleSyncLinkNote(budgetHolder))[0]!.textContent,
    ).toContain("Full");
    expect(staleSyncLinkNote(budgetHolder)).toContain(
      "An admin can choose a profile in Settings → Integrations.",
    );
  });
});
