/**
 * basis-entry.ts: a Roth basis row as form text, and what a save sends —
 * only the fields changed from what was read, so a stored figure the user
 * didn't touch (one below zero included) stays as stored.
 */
import { describe, it, expect } from "vitest";
import { basisEntryOf, enteredBasis } from "@/lib/pure/accounts/basis-entry";

const read = {
  contributionBasis: 0,
  conversionBasis: 3000,
  latestConversionYear: 2024,
  belowZero: { contributionBasis: -500 },
};

describe("basisEntryOf", () => {
  it("shows a figure below zero as it is stored", () => {
    expect(basisEntryOf(read)).toEqual({
      contributionBasis: "-500",
      conversionBasis: "3000",
      latestConversionYear: "2024",
    });
  });

  it("reads no row as an empty form", () => {
    expect(basisEntryOf(null)).toEqual({
      contributionBasis: "0",
      conversionBasis: "0",
      latestConversionYear: "",
    });
  });
});

describe("enteredBasis", () => {
  const loaded = basisEntryOf(read);

  it("sends only the changed field: an untouched stored figure below zero isn't sent", () => {
    expect(
      enteredBasis(loaded, { ...loaded, conversionBasis: "3500" }),
    ).toEqual({ conversionBasis: "3500" });
  });

  it("sends the figure below zero once the user changes it, to 0 too", () => {
    const fixed = { ...loaded, contributionBasis: "0" };
    expect(enteredBasis(loaded, fixed)).toEqual({ contributionBasis: "0" });
  });

  it("sends nothing for an unchanged row, and reads an emptied figure as 0", () => {
    expect(
      enteredBasis(loaded, { ...loaded, conversionBasis: "3000.00" }),
    ).toEqual({});
    expect(enteredBasis(loaded, { ...loaded, conversionBasis: "" })).toEqual({
      conversionBasis: "0",
    });
  });

  it("sends every field for a row not stored yet, and a cleared year as null", () => {
    expect(
      enteredBasis(null, {
        contributionBasis: "100",
        conversionBasis: "",
        latestConversionYear: "",
      }),
    ).toEqual({
      contributionBasis: "100",
      conversionBasis: "0",
      latestConversionYear: null,
    });
    expect(
      enteredBasis(loaded, { ...loaded, latestConversionYear: "" }),
    ).toEqual({ latestConversionYear: null });
  });
});
