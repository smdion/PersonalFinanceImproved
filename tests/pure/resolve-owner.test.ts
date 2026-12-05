import { describe, expect, it } from "vitest";
import { resolveOwner } from "@/lib/utils/resolve-owner";

describe("resolveOwner", () => {
  const peopleMap = new Map<number, string>([[1, "Alex"]]);

  it("names a person among the people", () => {
    expect(resolveOwner(1, peopleMap)).toEqual({
      kind: "person",
      id: 1,
      name: "Alex",
    });
  });

  it("reads no owner as joint", () => {
    expect(resolveOwner(null, peopleMap)).toEqual({ kind: "joint" });
    expect(resolveOwner(undefined, peopleMap)).toEqual({ kind: "joint" });
  });

  it("reads an owner not among the people as gone, keeping the id", () => {
    expect(resolveOwner(99, peopleMap)).toEqual({ kind: "gone", id: 99 });
  });
});
