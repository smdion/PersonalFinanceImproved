/**
 * A save dates a set bonus: one sent as an amount alone is set for the request's household year,
 * one sent with its year keeps it. Invented amounts only.
 */
import "../../../helpers/setup-mocks";
import { describe, it, expect } from "vitest";
import { datedSetBonus } from "@/server/services/profiles/salary-entry-writes";

const scope = { asOf: new Date("2026-03-07T12:00:00") };

describe("datedSetBonus", () => {
  it("gives an amount alone the request's year", () => {
    expect(datedSetBonus({ salary: 1, bonusOverride: 5_000 }, scope)).toEqual({
      salary: 1,
      bonusOverride: { amount: 5_000, year: 2026 },
    });
  });

  it("keeps a sent year, a cleared bonus and fields with no bonus", () => {
    const sent = { bonusOverride: { amount: 5_000, year: 2025 } };
    expect(datedSetBonus(sent, scope)).toBe(sent);
    expect(datedSetBonus({ bonusOverride: null }, scope)).toEqual({
      bonusOverride: null,
    });
    const noBonus: { salary: number; bonusOverride?: number } = {
      salary: 90_000,
    };
    expect(datedSetBonus(noBonus, scope)).toEqual({ salary: 90_000 });
  });
});
