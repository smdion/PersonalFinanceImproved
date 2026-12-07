import { describe, it, expect } from "vitest";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";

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
