/** The brokerage ramp is Portfolio saving: it lands in Portfolio brokerages only. */
import { describe, expect, it } from "vitest";
import {
  isPortfolioBrokerage,
  isRetirementBrokerage,
  rampBrokerages,
} from "@/lib/pure/accounts/brokerage-ramp";

type Part = Parameters<typeof rampBrokerages>[0][number] & { name: string };
const part = (
  name: string,
  parentCategory: string | undefined,
  origin?: "projected" | "synthetic",
): Part => ({
  name,
  category: "brokerage",
  parentCategory,
  ...(origin ? { origin } : {}),
});
const names = (parts: Part[]) => rampBrokerages(parts).map((p) => p.name);

describe("rampBrokerages", () => {
  it("takes the real Portfolio brokerages, never a Retirement one", () => {
    expect(
      names([
        part("Retirement", "Retirement"),
        part("Portfolio A", "Portfolio"),
        part("Portfolio B", "Portfolio"),
        part("Projected Portfolio", "Portfolio", "projected"),
      ]),
    ).toEqual(["Portfolio A", "Portfolio B"]);
  });

  it("takes the projected Portfolio brokerage when no real one is there", () => {
    expect(
      names([
        part("Retirement", "Retirement"),
        part("No parent", undefined),
        part("Projected Retirement", "Retirement", "projected"),
        part("Projected Portfolio", "Portfolio", "projected"),
      ]),
    ).toEqual(["Projected Portfolio"]);
  });

  it("leaves out the other account types", () => {
    expect(
      rampBrokerages([
        { category: "hsa", parentCategory: "Portfolio" },
        { category: "brokerage", parentCategory: "Portfolio" },
      ]).map((p) => p.category),
    ).toEqual(["brokerage"]);
  });

  it("throws when no Portfolio brokerage is there for the ramp", () => {
    expect(() =>
      rampBrokerages([
        part("Retirement", "Retirement"),
        part("Synthetic", "Retirement", "synthetic"),
        part("Projected Retirement", "Retirement", "projected"),
      ]),
    ).toThrow("A brokerage ramp has no Portfolio brokerage to land in");
  });
});

describe("isRetirementBrokerage and isPortfolioBrokerage", () => {
  it("read the brokerage's money parent: no parent is Retirement's", () => {
    const cases = [
      ["Retirement", true],
      ["Portfolio", false],
      [undefined, true],
      ["", true],
    ] as const;
    for (const [parent, retirement] of cases) {
      expect(isRetirementBrokerage("brokerage", parent)).toBe(retirement);
      expect(isPortfolioBrokerage("brokerage", parent)).toBe(!retirement);
    }
  });

  it("are false for a category that isn't the overflow target", () => {
    expect(isRetirementBrokerage("401k", "Retirement")).toBe(false);
    expect(isPortfolioBrokerage("401k", "Portfolio")).toBe(false);
  });
});
