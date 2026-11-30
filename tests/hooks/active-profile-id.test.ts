/** A saved active-profile id that names no profile, or isn't an id, reads as
 *  none chosen and marked missing; nothing writes another id in its place. */
import { describe, it, expect } from "vitest";
import { resolveActiveProfileId } from "@/lib/hooks/active-profile-id";

const profiles = [{ id: 3 }, { id: 4 }];

describe("resolveActiveProfileId", () => {
  it("reads a saved id that names a profile", () => {
    expect(resolveActiveProfileId(4, profiles, false)).toEqual({
      id: 4,
      missing: false,
    });
  });

  it("reads none saved as none chosen, not missing", () => {
    expect(resolveActiveProfileId(null, profiles, false)).toEqual({
      id: null,
      missing: false,
    });
  });

  it("reads a saved id that names no profile as none chosen, missing", () => {
    expect(resolveActiveProfileId(9, profiles, false)).toEqual({
      id: null,
      missing: true,
    });
  });

  it("reads a saved value that isn't an id as none chosen, missing", () => {
    expect(resolveActiveProfileId(null, profiles, true)).toEqual({
      id: null,
      missing: true,
    });
  });

  it("keeps the saved id while the profiles load", () => {
    expect(resolveActiveProfileId(9, undefined, false)).toEqual({
      id: 9,
      missing: false,
    });
  });
});
