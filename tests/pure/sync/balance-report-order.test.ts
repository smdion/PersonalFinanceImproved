/**
 * Which SimpleFIN balance report is kept: the stored pair stays only when
 * both are dated and the report is older (balance-date is when the balance
 * became what it is, https://www.simplefin.org/protocol.html).
 */
import { describe, it, expect } from "vitest";
import {
  newestCopyPerAccount,
  replacesStoredBalance,
} from "@/lib/pure/sync/balance-report-order";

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

describe("newestCopyPerAccount", () => {
  const copy = (id: string, balanceDate: Date | null, tag: string) => ({
    id,
    balanceDate,
    tag,
  });
  const pick = (...copies: ReturnType<typeof copy>[]) =>
    newestCopyPerAccount(copies).map((a) => a.tag);

  it("keeps the newest-dated copy of a repeated id, in either order", () => {
    expect(pick(copy("A", TUE, "new"), copy("A", MON, "old"))).toEqual(["new"]);
    expect(pick(copy("A", MON, "old"), copy("A", TUE, "new"))).toEqual(["new"]);
  });

  it("an undated copy is seen now, so it is the newest, in either order", () => {
    expect(pick(copy("A", null, "now"), copy("A", TUE, "dated"))).toEqual([
      "now",
    ]);
    expect(pick(copy("A", TUE, "dated"), copy("A", null, "now"))).toEqual([
      "now",
    ]);
  });

  it("a tie goes to the later copy; other accounts are kept as they come", () => {
    expect(
      pick(
        copy("A", TUE, "first"),
        copy("B", MON, "b"),
        copy("A", new Date(TUE), "second"),
      ),
    ).toEqual(["second", "b"]);
  });
});
