/** Whose money a stored parent makes it (`moneyParent`): Retirement for
 *  Retirement or no parent, else Portfolio; `isRetirementMoney` agrees. */
import { describe, expect, it } from "vitest";
import { isRetirementMoney, moneyParent } from "@/lib/config/account-types";

describe("moneyParent", () => {
  it.each([
    ["Retirement", "Retirement"],
    ["Portfolio", "Portfolio"],
    [undefined, "Retirement"],
    [null, "Retirement"],
    ["", "Retirement"],
  ] as const)("%s is %s money", (stored, parent) => {
    expect(moneyParent(stored)).toBe(parent);
    expect(isRetirementMoney(stored)).toBe(parent === "Retirement");
  });
});
