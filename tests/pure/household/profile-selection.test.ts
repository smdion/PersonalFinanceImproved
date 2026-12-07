/**
 * ProfileSelection (DESIGN § Profile Resolution): a page sends only what it
 * picked, the server hands the engine payload exactly those picks, and a
 * stale flat key is refused rather than dropped.
 */
import { describe, it, expect } from "vitest";
import {
  engineProfileOptions,
  profileSelectionFrom,
} from "@/lib/pure/household/profile-selection";
import {
  payProfileSelectionSchema,
  profileSelectionSchema,
} from "@/lib/pure/household/profile-selection.schema";

describe("profileSelectionFrom", () => {
  it("leaves out every key the page didn't pick", () => {
    expect(
      profileSelectionFrom({
        contributionProfileId: null,
        salaryProfileId: undefined,
        accumulationBudgetColumn: null,
      }),
    ).toEqual({});
  });

  it("groups the working budget's fields, keeping a typed 0", () => {
    expect(
      profileSelectionFrom({
        contributionProfileId: 2,
        retirementProfileId: 4,
        accumulationBudgetProfileId: 3,
        accumulationBudgetColumn: 1,
      }),
    ).toEqual({
      contribution: 2,
      retirement: 4,
      accumulationBudget: { profileId: 3, column: 1 },
    });
    expect(profileSelectionFrom({ accumulationExpenseOverride: 0 })).toEqual({
      accumulationBudget: { annualExpenses: 0 },
    });
  });
});

describe("engineProfileOptions", () => {
  it("gives back today's flat options, absent staying absent", () => {
    const picks = {
      contributionProfileId: 2,
      salaryProfileId: 1,
      accumulationBudgetProfileId: 3,
      accumulationExpenseOverride: 50_000,
    };
    expect(engineProfileOptions(profileSelectionFrom(picks))).toEqual({
      ...picks,
      retirementProfileId: undefined,
      accumulationBudgetColumn: undefined,
    });
    expect(
      Object.values(engineProfileOptions()).every((v) => v === undefined),
    ).toBe(true);
  });
});

describe("profileSelectionSchema", () => {
  it("refuses a flat key instead of stripping it", () => {
    expect(
      profileSelectionSchema.safeParse({ contributionProfileId: 2 }).success,
    ).toBe(false);
    expect(
      profileSelectionSchema.safeParse({
        accumulationBudget: { profileId: 3, extra: 1 },
      }).success,
    ).toBe(false);
  });

  it.each([0, -1, 2147483648])(
    "refuses a profile id of %j, which no integer column holds",
    (id) => {
      expect(profileSelectionSchema.safeParse({ salary: id }).success).toBe(
        false,
      );
      expect(
        profileSelectionSchema.safeParse({
          accumulationBudget: { profileId: id },
        }).success,
      ).toBe(false);
      expect(
        payProfileSelectionSchema.safeParse({ contribution: id }).success,
      ).toBe(false);
    },
  );

  it("takes the largest integer-column id, and a null pay pick", () => {
    expect(
      profileSelectionSchema.safeParse({ retirement: 2147483647 }).success,
    ).toBe(true);
    expect(payProfileSelectionSchema.safeParse({ salary: null }).success).toBe(
      true,
    );
  });

  it("refuses a Retirement budget: it lives on the Retirement Profile", () => {
    expect(
      profileSelectionSchema.safeParse({
        decumulationBudget: { annualExpenses: 90_000 },
      }).success,
    ).toBe(false);
  });
});
