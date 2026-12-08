/** The stored active-profile id reads as none chosen when it isn't a whole
 *  id, never refused; the value stays as stored. */
import "../../helpers/setup-mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeProfileIdFrom,
  activeProfileNotes,
} from "@/server/data/active-profile";
import {
  SK_ACTIVE_CONTRIB_PROFILE_ID,
  SK_ACTIVE_SALARY_PROFILE_ID,
} from "@/lib/constants/settings-keys";
import { logWarnOnce } from "@/lib/logger";

afterEach(() => vi.restoreAllMocks());

const rows = (value: unknown) => [{ key: SK_ACTIVE_CONTRIB_PROFILE_ID, value }];

describe("activeProfileIdFrom", () => {
  it("reads a whole id, stored as a number or as text", () => {
    expect(activeProfileIdFrom(rows(4), "contribution")).toBe(4);
    expect(activeProfileIdFrom(rows("4"), "contribution")).toBe(4);
  });

  it.each([
    ["no setting", []],
    ["a stored null", rows(null)],
  ])("reads %s as none chosen", (_, settings) => {
    expect(activeProfileIdFrom(settings, "contribution")).toBeNull();
  });

  it.each([
    ["text", rows("abc")],
    ["a fraction", rows(1.5)],
    ["an object", rows({ id: 4 })],
    ["zero", rows(0)],
    ["a negative", rows(-2)],
    ["a number past an integer column", rows(2147483648)],
    ["text past an integer column", rows("2147483648")],
  ])("reads %s as none chosen, and logs it", (_, settings) => {
    vi.mocked(logWarnOnce).mockClear();
    expect(activeProfileIdFrom(settings, "contribution")).toBeNull();
    expect(logWarnOnce).toHaveBeenCalledWith(
      "active_profile_id_unreadable",
      expect.any(String),
      expect.objectContaining({ kind: "contribution" }),
    );
  });
});

describe("activeProfileNotes", () => {
  it("names a stored active profile that is gone or can't be read", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(activeProfileNotes(rows("abc"), "contribution", false)).toEqual([
      "The saved active Contribution Profile is gone or can't be read, so none is active and no contributions are counted. Make one active in Profiles and Plans.",
    ]);
    expect(
      activeProfileNotes(
        [{ key: SK_ACTIVE_SALARY_PROFILE_ID, value: 99 }],
        "salary",
        false,
      ),
    ).toEqual([
      "The saved active Salary Profile is gone or can't be read, so none is active and no salaries are counted. Make one active in Profiles and Plans.",
    ]);
  });

  it("names nothing when the profile was found, or none is saved", () => {
    expect(activeProfileNotes(rows(4), "contribution", true)).toEqual([]);
    expect(activeProfileNotes([], "contribution", false)).toEqual([]);
  });
});
