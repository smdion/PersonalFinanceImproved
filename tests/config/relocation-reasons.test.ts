import { describe, expect, it } from "vitest";
import {
  RELOCATION_SIDES,
  YEAR_ADJUSTMENT_GAPS,
  relocationReasonKey,
  type RelocationReason,
} from "@/lib/config/relocation-reasons";
import { relocationReasonText } from "@/lib/config/display-labels/relocation";

const typedBelowZero = (
  side: (typeof RELOCATION_SIDES)[number],
  monthly: number,
): RelocationReason => ({ kind: "typed-amount-below-zero", side, monthly });
const gap = (
  year: number,
  kind: (typeof YEAR_ADJUSTMENT_GAPS)[number],
): RelocationReason => ({ kind: "year-adjustment-gap", year, gap: kind });

describe("relocationReasonText", () => {
  it.each([
    [
      typedBelowZero("current", -500),
      "The Current Budget's custom amount, -$500.00 a month, is below $0, so it spends its Budget Profile. Enter $0 or more, or clear it.",
    ],
    [
      typedBelowZero("relocation", -0.5),
      "The Relocation Budget's custom amount, -$0.50 a month, is below $0, so it spends its Budget Profile. Enter $0 or more, or clear it.",
    ],
    [
      gap(2027, "profile-gone"),
      "The 2027 year adjustment names a Budget Profile that no longer exists, so 2027 spends the relocation budget. Pick a Budget Profile or type an amount for 2027.",
    ],
    [
      gap(2027, "no-column"),
      "The 2027 year adjustment names a Budget Profile but no column, so 2027 spends the relocation budget. Pick a column or type an amount for 2027.",
    ],
    [
      gap(2029, "negative-amount"),
      "The 2029 year adjustment's typed amount is below $0, so 2029 spends the relocation budget. Type $0 or more, or pick a Budget Profile for 2029.",
    ],
  ])("words %j", (reason, text) => {
    expect(relocationReasonText(reason)).toBe(text);
  });
});

describe("every relocation reason", () => {
  it("has its own sentence, for each side and each gap", () => {
    const every: RelocationReason[] = [
      ...RELOCATION_SIDES.map((side) => typedBelowZero(side, -1)),
      ...YEAR_ADJUSTMENT_GAPS.map((kind) => gap(2030, kind)),
    ];
    const texts = every.map(relocationReasonText);
    expect(new Set(texts).size).toBe(every.length);
    for (const text of texts) expect(text).toMatch(/^The /);
  });

  it("has its own key, and one fact the same key however it was built", () => {
    const every: RelocationReason[] = [
      ...RELOCATION_SIDES.map((side) => typedBelowZero(side, -1)),
      ...YEAR_ADJUSTMENT_GAPS.map((kind) => gap(2030, kind)),
      gap(2031, "no-column"),
      typedBelowZero("current", -2),
    ];
    expect(new Set(every.map(relocationReasonKey)).size).toBe(every.length);
    expect(relocationReasonKey(gap(2030, "no-column"))).toBe(
      relocationReasonKey({
        gap: "no-column",
        year: 2030,
        kind: "year-adjustment-gap",
      }),
    );
  });
});
