import { describe, it, expect } from "vitest";
import { profilesWithResolvedActive } from "@/lib/pure/budget/listed-profiles";

const low = { id: 4, name: "Low", isActive: true };
const high = { id: 9, name: "High", isActive: true };
const inactive = { id: 1, name: "Off", isActive: false };

describe("profilesWithResolvedActive", () => {
  it("marks only the lowest id active and names the other row stored active, in either order", () => {
    for (const rows of [
      [inactive, low, high],
      [high, inactive, low],
    ]) {
      const listed = profilesWithResolvedActive(rows);
      expect(listed.map((p) => p.id)).toEqual(rows.map((p) => p.id));
      expect(listed.find((p) => p.id === 4)).toEqual({ ...low });
      expect(listed.find((p) => p.id === 9)).toEqual({
        ...high,
        isActive: false,
        alsoMarkedActive: true,
      });
      expect(listed.find((p) => p.id === 1)).toEqual({ ...inactive });
    }
  });

  it("leaves one active row as it is, with no extra field", () => {
    const listed = profilesWithResolvedActive([inactive, high]);
    expect(listed).toEqual([inactive, high]);
    expect(listed.some((p) => "alsoMarkedActive" in p)).toBe(false);
  });
});
