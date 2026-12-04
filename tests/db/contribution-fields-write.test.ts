/**
 * A Contribution Profile's fields as a write sends them: no match below 0,
 * and each number in range. The stored-read schemas keep reading either.
 */
import { describe, it, expect } from "vitest";
import {
  contribAccountActiveFieldsSchema,
  deductionActiveFieldsSchema,
} from "@/lib/db/shapes/json-schemas";
import {
  contributionAccountFieldsPatchWriteSchema,
  contributionActiveFieldsWriteSchema,
  deductionActiveFieldsWriteSchema,
} from "@/lib/db/shapes/match-write";

const refusedAt = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[] }[] };
}) => (result.success ? null : result.error?.issues[0]?.path.at(-1));

describe("contribution fields as a write sends them", () => {
  it.each([
    ["contributionValue", 1e13],
    ["employerMatchValue", "1e13"],
    ["employerMatchRate", 100.5],
    ["employerMaxMatchPct", "101"],
  ])("refuses %s past its range", (field, sent) => {
    expect(
      refusedAt(
        contributionAccountFieldsPatchWriteSchema.safeParse({ [field]: sent }),
      ),
    ).toBe(field);
  });

  it("takes a contribution and match in range, as text or a number", () => {
    expect(
      contributionAccountFieldsPatchWriteSchema.safeParse({
        contributionValue: 0.06,
        employerMatchValue: "50",
        employerMatchRate: "0.5",
        employerMaxMatchPct: 0.06,
      }).success,
    ).toBe(true);
  });

  it("refuses a deduction amount past a money column, alone or in a profile", () => {
    expect(
      refusedAt(
        deductionActiveFieldsWriteSchema.safeParse({ amountPerPeriod: "1e13" }),
      ),
    ).toBe("amountPerPeriod");
    expect(
      contributionActiveFieldsWriteSchema.safeParse({
        contributionAccounts: {},
        deductions: { "4": { amountPerPeriod: "1e13" } },
      }).success,
    ).toBe(false);
  });

  it("a stored entry past these ranges still reads", () => {
    expect(
      contribAccountActiveFieldsSchema.safeParse({ employerMatchRate: 500 })
        .success,
    ).toBe(true);
    expect(
      deductionActiveFieldsSchema.safeParse({ amountPerPeriod: "1e13" })
        .success,
    ).toBe(true);
  });
});
