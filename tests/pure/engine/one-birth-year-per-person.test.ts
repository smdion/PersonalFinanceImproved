/**
 * A person's birth year is the one in `people`: the engine gates each
 * account on its owner's, notes an account whose owner isn't there, and
 * refuses an input whose other copies of a person's age disagree with it
 * (`input-validation.ts`, `context.ts`).
 */
import { describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineDecumulationYear,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";

/** Ann and Bo, both 50 in 2026 (born 1976), Ann's Roth IRA all growth. */
const couple = (overrides: Partial<ProjectionInput> = {}) =>
  household(
    [
      acct("Ann Roth IRA", "ira", 400000, 1, "taxFree"),
      acct("Bo Brokerage", "brokerage", 400000, 2, "afterTax"),
    ],
    {
      asOfDate: new Date("2026-01-01"),
      currentAge: 50,
      birthYear: 1976,
      perPersonBirthYears: [1976, 1976],
      socialSecurityEntries: [1, 2].map((personId) => ({
        personId,
        personName: personId === 1 ? "Ann" : "Bo",
        birthYear: 1976,
        startAge: 70,
        annualAmount: 0,
      })),
      retirementYear: 2026,
      projectionEndYear: 2030,
      currentSalary: 0,
      annualExpenses: 40000,
      decumulationAnnualExpenses: 40000,
      ...overrides,
    },
  );

describe("one birth year per person", () => {
  it("an account's owner is gated on their age in people, whatever the account says", () => {
    const input = couple();
    const stated = {
      ...input,
      individualAccounts: input.individualAccounts.map((ia) =>
        ia.ownerPersonId === 1
          ? { ...ia, ownerBirth: { year: 1940, month: 1 } }
          : ia,
      ),
    };
    const first = (i: ProjectionInput) =>
      calculateProjection(i).projectionByYear.find(
        (y): y is EngineDecumulationYear => y.phase === "decumulation",
      )!;
    const roth = first(stated).individualAccountBalances.find(
      (a) => a.name === "Ann Roth IRA",
    );
    // Ann is 50: her Roth growth is locked, not qualified as at 86.
    expect(roth?.draw?.eligibilityLocked).toBe(true);
    expect(first(stated)).toEqual(first(input));
  });

  it("an account whose owner isn't among the people runs with no owner's age, and a note names it", () => {
    // Bo alone: Ann's Roth IRA still names Ann (person 1) as its owner.
    const input = couple({
      people: [{ personId: 2, birthYear: 1976, birthMonth: 1 }],
      perPersonBirthYears: [1976],
      primaryPersonId: 2,
      socialSecurityEntries: couple().socialSecurityEntries?.slice(1),
    });
    const result = calculateProjection(input);
    expect(result.warnings.filter((w) => w.includes("Ann Roth IRA"))).toEqual([
      `Account "Ann Roth IRA" names an owner who isn't among the household's people. No person's age rules apply to it: early-withdrawal age, RMDs and QCDs. Its money still counts in the household's figures. Set its owner so its age rules apply.`,
    ]);
    const firstRetired = result.projectionByYear.find(
      (y): y is EngineDecumulationYear => y.phase === "decumulation",
    )!;
    const roth = firstRetired.individualAccountBalances.find(
      (a) => a.name === "Ann Roth IRA",
    );
    // Its money stays in the household's figures; no owner's age locks it.
    expect(roth?.balance).toBeGreaterThan(0);
    expect(roth?.draw?.eligibilityLocked).not.toBe(true);
  });

  it("no person's RMD counts an account whose owner isn't among the people, and its parts share one note", () => {
    // Ann alone, 78: her IRA is due an RMD; Cy (person 3) isn't a person.
    const input = household(
      [
        acct("Ann IRA", "ira", 300000, 1),
        acct("Cy IRA", "ira", 200000, 3),
        acct("Cy IRA", "ira", 50000, 3, "taxFree"),
      ],
      {
        people: [{ personId: 1, birthYear: 1948, birthMonth: 1 }],
        perPersonBirthYears: [1948],
        socialSecurityEntries: [
          {
            personId: 1,
            personName: "Ann",
            birthYear: 1948,
            startAge: 70,
            annualAmount: 0,
          },
        ],
      },
    );
    const result = calculateProjection(input);
    expect(result.warnings.filter((w) => w.includes("Cy IRA"))).toHaveLength(1);
    const firstYear = result.projectionByYear.find(
      (y): y is EngineDecumulationYear => y.phase === "decumulation",
    )!;
    expect(
      firstYear.rmdByPerson?.map((p) => [
        p.personId,
        p.priorYearEndTradBalance,
      ]),
    ).toEqual([[1, 300000]]);
    expect(
      firstYear.individualAccountBalances
        .filter((a) => a.name === "Cy IRA")
        .map((a) => a.balance > 0),
    ).toEqual([true, true]);
  });

  it.each([
    [
      "a Social Security entry whose birth year isn't its person's",
      {
        socialSecurityEntries: [
          {
            personId: 2,
            personName: "Bo",
            birthYear: 1980,
            startAge: 70,
            annualAmount: 0,
          },
        ],
      },
      "Social Security entry 2 (born 1980) isn't among the household's people",
    ],
    [
      "a spousal excess that starts in the entry's own claim month",
      {
        socialSecurityEntries: [
          {
            personId: 2,
            personName: "Bo",
            birthYear: 1976,
            startAge: 70,
            annualAmount: 1,
            fromSpouseFiling: { year: 2046, month: 1, annualAmount: 2 },
          },
        ],
      },
      "Social Security entry 2's spousal excess doesn't start after its own claim month",
    ],
    [
      "a primary person who isn't among the people",
      { primaryPersonId: 3 },
      "The engine input names no primary person",
    ],
    [
      "an age that isn't the primary person's",
      { currentAge: 49 },
      "currentAge 49 disagrees with person 1's birth year 1976 (age 50)",
    ],
    [
      "per-person birth years that aren't the people's",
      { perPersonBirthYears: [1976, 1980] },
      "perPersonBirthYears 1976, 1980 disagree with the people's birth years 1976, 1976",
    ],
  ])("refuses %s", (_case, overrides, message) => {
    expect(() => calculateProjection({ ...couple(), ...overrides })).toThrow(
      message,
    );
  });
});
