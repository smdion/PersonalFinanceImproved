import { describe, it, expect } from "vitest";
import {
  getPrimaryPerson,
  peopleWithResolvedPrimary,
} from "@/lib/pure/household/primary-person";

describe("getPrimaryPerson", () => {
  it("returns the person with isPrimaryUser=true", () => {
    const people = [
      { id: 1, isPrimaryUser: false, name: "Partner" },
      { id: 2, isPrimaryUser: true, name: "Primary" },
    ];
    expect(getPrimaryPerson(people)?.name).toBe("Primary");
  });

  it("falls back to the lowest id when no primary flag", () => {
    const people = [
      { id: 2, isPrimaryUser: false, name: "Second" },
      { id: 1, isPrimaryUser: false, name: "First" },
    ];
    expect(getPrimaryPerson(people)?.name).toBe("First");
  });

  it("with two marked primary, returns the lowest id whatever the order", () => {
    const people = [
      { id: 1, isPrimaryUser: false, name: "Unmarked" },
      { id: 5, isPrimaryUser: true, name: "Later" },
      { id: 3, isPrimaryUser: true, name: "Earlier" },
    ];
    expect(getPrimaryPerson(people)?.name).toBe("Earlier");
  });

  it("returns null for empty array", () => {
    expect(getPrimaryPerson([])).toBeNull();
  });
});

describe("peopleWithResolvedPrimary", () => {
  it("marks only those marked primary whom Ledgr doesn't read", () => {
    const people = [
      { id: 1, isPrimaryUser: false },
      { id: 5, isPrimaryUser: true },
      { id: 3, isPrimaryUser: true },
    ];
    expect(peopleWithResolvedPrimary(people)).toEqual([
      { id: 1, isPrimaryUser: false },
      { id: 5, isPrimaryUser: true, alsoMarkedPrimary: true },
      { id: 3, isPrimaryUser: true },
    ]);
  });

  it("leaves a household with one or no marks as it is", () => {
    const one = [
      { id: 1, isPrimaryUser: true },
      { id: 2, isPrimaryUser: false },
    ];
    const none = [{ id: 1, isPrimaryUser: false }];
    expect(peopleWithResolvedPrimary(one)).toEqual(one);
    expect(peopleWithResolvedPrimary(none)).toEqual(none);
  });
});
