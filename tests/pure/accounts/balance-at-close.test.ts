/**
 * A feed's balance at a close, from its reports dated by close. A report
 * is dated when the balance became what it is, so a quiet balance sends no
 * new one: its change into a close is told once the feed is seen since.
 */
import { describe, it, expect } from "vitest";
import {
  addedFrom,
  balanceAtFrom,
  balanceChangeInto,
} from "@/lib/pure/accounts/balance-at-close";

/** Feed 1 last changed on Oct 28; feed 2 changed into Oct 30. */
const REPORTS: Record<number, { day: string; balance: number }[]> = {
  1: [
    { day: "2026-10-27", balance: 480 },
    { day: "2026-10-28", balance: 500 },
  ],
  2: [
    { day: "2026-10-28", balance: 100 },
    { day: "2026-10-30", balance: 112.5 },
  ],
};
const reportsOf = (id: number) => REPORTS[id] ?? [];

describe("balanceAtFrom", () => {
  it("a close's balance is the latest report on or before it", () => {
    const at = balanceAtFrom(reportsOf, new Map([[1, "2026-10-30"]]));
    expect(at(1, "2026-10-30", true)).toBe(500);
    expect(at(1, "2026-10-29", false)).toBe(500);
    expect(at(1, "2026-10-27", true)).toBe(480);
  });

  it("into a close the feed wasn't seen since: not told yet", () => {
    const at = balanceAtFrom(reportsOf, new Map([[1, "2026-10-29"]]));
    expect(at(1, "2026-10-30", true)).toBeNull();
    expect(at(1, "2026-10-30", false)).toBe(500);
    expect(at(1, "2026-10-29", true)).toBe(500);
  });

  it("a report dated on the close tells it, whatever the sighting shows", () => {
    const at = balanceAtFrom(reportsOf, new Map([[2, "2026-10-29"]]));
    expect(at(2, "2026-10-30", true)).toBe(112.5);
  });

  it("a feed never seen, or with no report by then, can't be told", () => {
    const at = balanceAtFrom(reportsOf, new Map([[1, "2026-10-30"]]));
    expect(at(2, "2026-10-31", true)).toBeNull();
    expect(at(1, "2026-10-26", false)).toBeNull();
  });
});

describe("balanceChangeInto", () => {
  const seen = new Map([
    [1, "2026-10-30"],
    [2, "2026-10-30"],
  ]);
  const at = balanceAtFrom(reportsOf, seen);

  it("a quiet balance seen since the close changed by zero", () => {
    expect(balanceChangeInto([1], "2026-10-30", at)).toBe(0);
  });

  it("adds each feed's change into the close", () => {
    expect(balanceChangeInto([1, 2], "2026-10-30", at)).toBe(12.5);
  });

  it("null while any feed's change isn't told", () => {
    const late = balanceAtFrom(
      reportsOf,
      new Map([
        [1, "2026-10-29"],
        [2, "2026-10-30"],
      ]),
    );
    expect(balanceChangeInto([1, 2], "2026-10-30", late)).toBeNull();
  });

  it("a report dated after the close tells it, wherever it sorts", () => {
    const proven = balanceAtFrom(
      () => [
        { day: "2026-10-31", balance: 120 },
        { day: "2026-10-28", balance: 100 },
      ],
      new Map(),
    );
    expect(proven(1, "2026-10-30", true)).toBe(100);
  });
});

describe("addedFrom", () => {
  const fromShares = () => 7;

  it("money added: the balance change less the market's move", () => {
    expect(addedFrom(150.25, 100, fromShares)).toBe(50.25);
  });

  it("an unchanged balance whose funds moved isn't told: share counts", () => {
    expect(addedFrom(0, 40, fromShares)).toBe(7);
    expect(addedFrom(0, 40, () => null)).toBeNull();
  });

  it("an unchanged balance with no market move added nothing", () => {
    expect(addedFrom(0, 0, fromShares)).toBe(0);
  });

  it("a change or move that can't be told: share counts", () => {
    expect(addedFrom(null, 40, fromShares)).toBe(7);
    expect(addedFrom(10, null, fromShares)).toBe(7);
  });
});
