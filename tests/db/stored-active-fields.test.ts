/**
 * contribution_active_fields is checked entry by entry on read: a field
 * this version can't read is left out of its entry, an entry with nothing
 * left to read is left out whole, each is named, and nothing is written.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readContributionActiveFields,
  storedActiveFieldsBucket,
  unreadableActiveFieldNotes,
  withUnreadFields,
} from "@/lib/db/stored-active-fields";

afterEach(() => vi.restoreAllMocks());

const NONE = { root: false, buckets: [], entries: [] };
const paired = { contributionValue: "5", contributionMethod: "fixed_annual" };

describe("readContributionActiveFields", () => {
  it("returns both buckets of a valid row as stored, without a warning", () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    const stored = {
      contributionAccounts: {
        "5": { contributionValue: "100", contributionMethod: "fixed_annual" },
      },
      deductions: { "2": { amountPerPeriod: "40" } },
    };
    const read = readContributionActiveFields(stored, 1);
    expect(read.contributionAccounts).toBe(stored.contributionAccounts);
    expect(read.deductions).toBe(stored.deductions);
    expect(read.unreadable).toEqual(NONE);
    expect(logged).not.toHaveBeenCalled();
  });

  it("reads a missing bucket as empty", () => {
    expect(readContributionActiveFields({}, 1)).toEqual({
      contributionAccounts: {},
      deductions: {},
      unreadable: NONE,
    });
  });

  it("reads past a key the shape doesn't know (a newer Ledgr's), returning the entry as stored, without a warning", () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    const entry = { ...paired, catchupRoute: "roth" };
    const read = readContributionActiveFields(
      { contributionAccounts: { "9": entry }, newerBucket: {} },
      3,
    );
    expect(read.contributionAccounts["9"]).toBe(entry);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a value outside a closed set",
      { ...paired, employerMatchType: "retired_kind" },
      paired,
      ["employerMatchType"],
    ],
    [
      "a refused value beside a key the shape doesn't know",
      { ...paired, legacyField: 1, isActive: "yes" },
      { ...paired, legacyField: 1 },
      ["isActive"],
    ],
    [
      "a value without its method",
      { contributionValue: "5", fromBonus: true },
      { fromBonus: true },
      ["contributionValue"],
    ],
  ])(
    "leaves out %s, keeping the rest of the entry, and logs it once",
    (_, entry, kept, fields) => {
      const logged = vi.spyOn(console, "log").mockImplementation(() => {});
      for (let i = 0; i < 2; i++) {
        const read = readContributionActiveFields(
          { contributionAccounts: { "9": entry, "10": paired } },
          3,
        );
        expect(read.contributionAccounts).toEqual({ "9": kept, "10": paired });
        expect(read.unreadable.entries).toEqual([
          { bucket: "contributionAccounts", id: "9", fields },
        ]);
      }
      expect(logged).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(logged.mock.calls[0]![0]))).toMatchObject({
        event: "contribution_active_fields_unexpected_shape",
        profileId: 3,
      });
    },
  );

  it.each([
    [
      "a value with an unknown method",
      { contributionValue: "5", contributionMethod: "fortnightly" },
      { amountPerPeriod: 25 },
    ],
    ["not an object", 7, 7],
    [
      "a method with no value (a refusal no one field fixes)",
      { contributionMethod: "fixed_annual" },
      7,
    ],
  ])("leaves out a whole entry that is %s", (_, account, deduction) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const read = readContributionActiveFields(
      {
        contributionAccounts: { "9": account },
        deductions: { "9": deduction },
      },
      3,
    );
    expect(read.contributionAccounts).toEqual({});
    expect(read.deductions).toEqual({});
    expect(read.unreadable.entries).toEqual([
      { bucket: "contributionAccounts", id: "9", fields: null },
      { bucket: "deductions", id: "9", fields: null },
    ]);
  });

  it("reads a bucket that isn't an object as empty, marked unreadable", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const read = readContributionActiveFields(
      { contributionAccounts: { "1": paired }, deductions: [1] },
      3,
    );
    expect(read.contributionAccounts).toEqual({ "1": paired });
    expect(read.deductions).toEqual({});
    expect(read.unreadable.buckets).toEqual(["deductions"]);
  });

  it.each([
    ["a JSON null", null],
    ["an array", []],
    ["a scalar", 42],
    ["a double-encoded string", JSON.stringify({ contributionAccounts: {} })],
  ])("reads a root that is %s as no fields, marked unreadable", (_, root) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(readContributionActiveFields(root, 41)).toEqual({
      contributionAccounts: {},
      deductions: {},
      unreadable: { ...NONE, root: true },
    });
  });
});

describe("withUnreadFields", () => {
  it("puts back what the read left out, unless the save sets it", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const stored = {
      contributionAccounts: {
        "1": { ...paired, employerMatchType: "retired_kind" },
        "2": 7,
        "3": 8,
      },
      deductions: "odd",
      newerBucket: { x: 1 },
    };
    const next = {
      contributionAccounts: {
        "1": { contributionValue: "6", contributionMethod: "fixed_annual" },
        "3": paired,
      },
      deductions: {},
    };
    expect(withUnreadFields(stored, next)).toEqual({
      contributionAccounts: {
        "1": {
          employerMatchType: "retired_kind",
          contributionValue: "6",
          contributionMethod: "fixed_annual",
        },
        "2": 7,
        "3": paired,
      },
      deductions: "odd",
      newerBucket: { x: 1 },
    });
  });
});

describe("storedActiveFieldsBucket", () => {
  it.each([
    ["an object root", { deductions: { "7": 1 } }, { "7": 1 }],
    ["a root with no such bucket", {}, {}],
    ["a JSON-null root", null, null],
    ["a bucket that isn't an object", { deductions: [1] }, null],
  ])("reads %s by key, unread", (_, root, bucket) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(storedActiveFieldsBucket(root, "deductions")).toEqual(bucket);
  });
});

describe("unreadableActiveFieldNotes", () => {
  const names = {
    contributionAccounts: new Map([["1", "Invented 401(k)"]]),
    deductions: new Map([["7", "Invented dental"]]),
  };
  const where = 'Contribution Profile "Plan B"';
  const cant = "can't be read by this version of Ledgr";

  it("names each entry by its row's name and skips a row that is gone", () => {
    expect(
      unreadableActiveFieldNotes(
        {
          name: "Plan B",
          unreadable: {
            root: false,
            buckets: [],
            entries: [
              { bucket: "contributionAccounts", id: "1", fields: ["isActive"] },
              { bucket: "deductions", id: "7", fields: null },
              { bucket: "deductions", id: "99", fields: null },
            ],
          },
        },
        names,
      ),
    ).toEqual([
      `The saved on/off setting for Invented 401(k) in ${where} ${cant}, so Invented 401(k)'s own setting applies instead. Update Ledgr, or set it again.`,
      `The saved deduction for Invented dental in ${where} ${cant}, so it's left out. Update Ledgr, or enter it again.`,
    ]);
  });

  it("names an unreadable root or bucket once", () => {
    const note = (
      unreadable: Parameters<
        typeof unreadableActiveFieldNotes
      >[0]["unreadable"],
    ) => unreadableActiveFieldNotes({ name: "Plan B", unreadable }, names);
    expect(note({ ...NONE, root: true })).toEqual([
      `The saved contributions and deductions in ${where} ${cant}, so it sets none. Update Ledgr, or enter them again.`,
    ]);
    expect(note({ ...NONE, buckets: ["deductions"] })).toEqual([
      `The saved deductions in ${where} ${cant}, so it sets none. Update Ledgr, or enter them again.`,
    ]);
  });
});
