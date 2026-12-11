import { describe, it, expect } from "vitest";
import { extraPaycheckSavingsForYear } from "@/lib/pure/paycheck/extra-paycheck-savings";

// 2027's biweekly paydays from Fri 1 Jan 2027: January, July and December have three.
const routed = (baseNetPayPerCheck?: number) => ({
  employerName: "Example Works",
  payPeriod: "biweekly",
  anchorPayDate: "2027-01-01",
  extraPaycheckRouting: {
    rules: [{ from: "2027-01" }],
    ...(baseNetPayPerCheck === undefined ? {} : { baseNetPayPerCheck }),
  },
});

describe("extraPaycheckSavingsForYear", () => {
  it("counts each 3-payday month at the saved base net pay", () => {
    expect(extraPaycheckSavingsForYear([routed(1500)], 2027)).toEqual({
      total: 4500,
      noBasePay: [],
    });
  });

  it("names a Savings routing with no saved base pay and adds nothing for it", () => {
    expect(extraPaycheckSavingsForYear([routed(), routed(1000)], 2027)).toEqual(
      { total: 3000, noBasePay: ["Example Works"] },
    );
  });

  it("leaves out a job in Budget mode or not paid biweekly, unnamed", () => {
    const budgetMode = { ...routed(), extraPaycheckRouting: { rules: [] } };
    const monthly = { ...routed(), payPeriod: "monthly" };
    expect(extraPaycheckSavingsForYear([budgetMode, monthly], 2027)).toEqual({
      total: 0,
      noBasePay: [],
    });
  });
});
