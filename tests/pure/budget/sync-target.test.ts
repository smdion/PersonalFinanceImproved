import { describe, it, expect } from "vitest";
import {
  resolveSyncTarget,
  syncedBudgetProfile,
} from "@/lib/pure/budget/sync-target";

const profiles = [
  { id: 1, isActive: false, columnLabels: ["A", "B", "C"] },
  { id: 2, isActive: true, columnLabels: ["A", "B"] },
];

describe("resolveSyncTarget", () => {
  it("reads the linked profile and its column", () => {
    expect(
      resolveSyncTarget({ linkedProfileId: 1, linkedColumnIndex: 2 }, profiles),
    ).toEqual({
      profile: profiles[0],
      linkedProfileId: 1,
      column: 2,
      staleLink: false,
    });
  });

  it("reads the active profile when no link is set", () => {
    expect(
      resolveSyncTarget(
        { linkedProfileId: null, linkedColumnIndex: null },
        profiles,
      ),
    ).toEqual({
      profile: profiles[1],
      linkedProfileId: null,
      column: 0,
      staleLink: false,
    });
    expect(resolveSyncTarget(undefined, profiles).profile).toBe(profiles[1]);
  });

  it("reads a link naming no profile as none chosen, and says so", () => {
    expect(
      resolveSyncTarget({ linkedProfileId: 9, linkedColumnIndex: 1 }, profiles),
    ).toEqual({
      profile: profiles[1],
      linkedProfileId: null,
      column: 1,
      staleLink: true,
    });
  });

  it("keeps the column inside the profile's columns", () => {
    expect(
      resolveSyncTarget({ linkedProfileId: 2, linkedColumnIndex: 7 }, profiles)
        .column,
    ).toBe(1);
  });

  it("has no profile when none is linked or active", () => {
    expect(
      resolveSyncTarget(undefined, [{ ...profiles[0]!, isActive: false }])
        .profile,
    ).toBeNull();
  });
});

describe("syncedBudgetProfile", () => {
  const synced = (linkedProfileId: number | null) =>
    syncedBudgetProfile(
      resolveSyncTarget({ linkedProfileId, linkedColumnIndex: 0 }, profiles),
    );

  it("marks the linked profile", () => {
    expect(synced(1)).toEqual({ id: 1, stale: false });
  });

  it("marks the active profile, as stale, for a link naming a deleted one", () => {
    expect(synced(99)).toEqual({ id: 2, stale: true });
  });

  it("marks none when no link is chosen, or no profile is active", () => {
    expect(synced(null)).toBeNull();
    expect(
      syncedBudgetProfile(
        resolveSyncTarget({ linkedProfileId: 99, linkedColumnIndex: 0 }, [
          { ...profiles[0]!, isActive: false },
        ]),
      ),
    ).toBeNull();
  });
});
