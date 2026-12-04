/**
 * Which SimpleFIN balance report is kept: the stored pair stays only when
 * both are dated and the report is older (balance-date is when the balance
 * became what it is, https://www.simplefin.org/protocol.html).
 */
import { describe, it, expect } from "vitest";
import { replacesStoredBalance } from "@/lib/pure/sync/balance-report-order";

const MON = new Date("2026-07-06T20:00:00Z");
const TUE = new Date("2026-07-07T20:00:00Z");

describe("replacesStoredBalance", () => {
  it("an older report keeps the stored pair", () => {
    expect(replacesStoredBalance(MON, TUE)).toBe(false);
  });

  it("a newer report, or one dated the same, replaces it", () => {
    expect(replacesStoredBalance(TUE, MON)).toBe(true);
    expect(replacesStoredBalance(TUE, new Date(TUE))).toBe(true);
  });

  it("an undated report counts as seen now; a dated one replaces an undated one", () => {
    expect(replacesStoredBalance(null, TUE)).toBe(true);
    expect(replacesStoredBalance(MON, null)).toBe(true);
    expect(replacesStoredBalance(null, null)).toBe(true);
  });
});
