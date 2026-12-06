import { describe, it, expect } from "vitest";
import { resolveSyncTarget } from "@/lib/pure/budget/sync-target";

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
