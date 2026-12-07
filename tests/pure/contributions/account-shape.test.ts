import { describe, expect, it } from "vitest";
import { savedAccountRefusal } from "@/lib/pure/contributions/account-shape";
import {
  JOINT_PAYROLL_REFUSED,
  JOINT_PERCENT_REFUSED,
  OWNERSHIP_REFUSED,
} from "@/lib/config/display-labels";

const individual = {
  ownership: "individual" as const,
  personId: 1,
  accountType: "401k" as const,
  jobId: null,
  employerMatchType: "none" as const,
};
const joint = {
  ...individual,
  ownership: "joint" as const,
  personId: null,
  accountType: "brokerage" as const,
};

describe("savedAccountRefusal", () => {
  it("passes an individual account with an owner and a joint one without", () => {
    expect(savedAccountRefusal(individual)).toBeNull();
    expect(savedAccountRefusal(joint)).toBeNull();
  });

  it("refuses an owner that doesn't match the ownership", () => {
    expect(savedAccountRefusal({ ...individual, personId: null })).toBe(
      OWNERSHIP_REFUSED.personId,
    );
    expect(savedAccountRefusal({ ...joint, personId: 1 })).toBe(
      OWNERSHIP_REFUSED.personId,
    );
  });

  it("refuses a joint account of a type with an IRS limit", () => {
    expect(savedAccountRefusal({ ...joint, accountType: "401k" })).toBe(
      OWNERSHIP_REFUSED.limitedType,
    );
  });

  it("refuses a joint account with no job a percent match or Payroll Deduction", () => {
    expect(
      savedAccountRefusal({
        ...joint,
        employerMatchType: "percent_of_contribution",
      }),
    ).toBe(JOINT_PERCENT_REFUSED.match);
    expect(savedAccountRefusal({ ...joint, isPayrollDeducted: true })).toBe(
      JOINT_PAYROLL_REFUSED,
    );
    expect(
      savedAccountRefusal({ ...joint, jobId: 7, isPayrollDeducted: true }),
    ).toBeNull();
  });
});
