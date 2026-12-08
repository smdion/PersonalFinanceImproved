/**
 * The Retirement Profiles list: duplicating a profile opens the copy for
 * viewing and leaves the active profile as it was.
 *
 * Invented profiles: "Current" (active) and "Retire Early".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider } from "@/lib/context/user-context";
import { SK_ACTIVE_RETIREMENT_PROFILE_ID } from "@/lib/constants/settings-keys";
import {
  mutationCalls,
  resetTrpcMock,
  setMutationResult,
  setQuery,
} from "./trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { RetirementProfileManager } from "@/components/profiles/retirement/retirement-profile-manager";

beforeEach(() => {
  resetTrpcMock();
  localStorage.clear();
  setQuery("retirement.retirementProfiles.list", [
    { id: 1, name: "Current", taxParamsYear: null },
    { id: 2, name: "Retire Early", taxParamsYear: null },
  ]);
  setQuery("settings.taxBrackets.list", []);
  setQuery("settings.appSettings.list", [
    { key: SK_ACTIVE_RETIREMENT_PROFILE_ID, value: 1 },
  ]);
});

function renderManager(onViewingProfileChange = vi.fn()) {
  render(
    <UserProvider user={{ name: "Alex", role: "admin", permissions: [] }}>
      <TooltipProvider>
        <RetirementProfileManager
          viewingProfileId={2}
          onViewingProfileChange={onViewingProfileChange}
        />
      </TooltipProvider>
    </UserProvider>,
  );
  return onViewingProfileChange;
}

describe("RetirementProfileManager", () => {
  it("a duplicated profile opens for viewing; the active profile stays", () => {
    setMutationResult("retirement.retirementProfiles.duplicate", { id: 3 });
    const onView = renderManager();
    fireEvent.click(screen.getAllByRole("button", { name: "duplicate" })[1]!);
    fireEvent.change(screen.getByLabelText("New profile name"), {
      target: { value: "Retire at 60" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(mutationCalls("retirement.retirementProfiles.duplicate")).toEqual([
      { sourceProfileId: 2, name: "Retire at 60" },
    ]);
    expect(onView).toHaveBeenLastCalledWith(3);
    expect(mutationCalls("settings.appSettings.upsert")).toEqual([]);
  });

  it("the header names the viewed profile the copy starts from", () => {
    renderManager();
    fireEvent.click(
      screen.getByRole("button", {
        name: "New profile (copy of Retire Early)",
      }),
    );
    expect(screen.getByLabelText("Copy of")).toHaveValue("2");
    fireEvent.change(screen.getByLabelText("Copy of"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("New profile name"), {
      target: { value: "Lean" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(mutationCalls("retirement.retirementProfiles.duplicate")).toEqual([
      { sourceProfileId: 1, name: "Lean" },
    ]);
  });

  it("a non-admin is told who can add profiles", () => {
    render(
      <UserProvider user={{ name: "Sam", role: "viewer", permissions: [] }}>
        <TooltipProvider>
          <RetirementProfileManager
            viewingProfileId={2}
            onViewingProfileChange={vi.fn()}
          />
        </TooltipProvider>
      </UserProvider>,
    );
    expect(
      screen.getByText("Only an admin can add Retirement Profiles."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New profile/ })).toBeNull();
  });
});
