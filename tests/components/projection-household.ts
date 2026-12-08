/**
 * An invented household for the projection card's smoke tests (rows and
 * card level), and the payload `projection.computeProjection` answers with
 * for it. The engine runs for real; only the router around it is stood in.
 *
 * Ann and Bo, both 50 in 2026. Ann stops work in 2029, Bo in 2033 (the plan
 * retires then). Ann's 401k and Roth IRA stay locked until she turns 59½ in
 * 2036; Bo's brokerage is the only money reachable before then, and runs out
 * in 2035. The accounts are performance accounts 71–73, as the Tax Buckets
 * smoke test's snapshot names them.
 */
import type {
  ProjectionInput,
  ProjectionResult,
} from "@/lib/pure/engine/types";
import { acct, household } from "../pure/fixtures/two-person-household";
import { twoEarners } from "../pure/fixtures/two-earners";
import { paysInto } from "../pure/fixtures/engine-fixtures";
import { withAccountId } from "../pure/fixtures/engine-input";

const BIRTH_YEAR = 1976;
export const people = [
  { id: 1, name: "Ann", birthYear: BIRTH_YEAR },
  { id: 2, name: "Bo", birthYear: BIRTH_YEAR },
];

export function annAndBo(
  overrides: Partial<ProjectionInput> = {},
): ProjectionInput {
  return household(
    [
      {
        ...acct("Ann 401k", "401k", 300000, 1, "preTax"),
        performanceAccountId: 71,
      },
      {
        ...acct("Ann Roth IRA", "ira", 150000, 1, "taxFree"),
        performanceAccountId: 72,
      },
      {
        ...acct("Bo Brokerage", "brokerage", 250000, 2, "afterTax"),
        performanceAccountId: 73,
      },
    ],
    {
      asOfDate: new Date("2026-01-01"),
      currentAge: 50,
      birthYear: BIRTH_YEAR,
      perPersonBirthYears: [BIRTH_YEAR, BIRTH_YEAR],
      // Ann born in July: 59½ in January 2036, so all of 2035 is locked.
      people: [
        {
          personId: 1,
          birthYear: BIRTH_YEAR,
          birthMonth: 7,
          medicarePartD: true,
        },
        {
          personId: 2,
          birthYear: BIRTH_YEAR,
          birthMonth: 1,
          medicarePartD: true,
        },
      ],
      socialSecurityEntries: people.map((p) => ({
        personId: p.id,
        personName: p.name,
        birthYear: BIRTH_YEAR,
        startAge: 70,
        annualAmount: 0,
      })),
      retirementYear: 2033,
      retirementYearByPerson: { 1: 2029, 2: 2033 },
      projectionEndYear: 2040,
      salaryByPerson: { 1: 90000, 2: 70000 },
      currentSalary: 160000,
      salaryGrowthRate: 0.02,
      annualExpenses: 90000,
      decumulationAnnualExpenses: 90000,
      inflationRate: 0,
      returnRates: Array.from({ length: 70 }, (_, i) => ({
        label: `Age ${30 + i}`,
        rate: 0.05,
      })),
      ...overrides,
    },
  );
}

/** One 401(k) spec of a fixed yearly amount into its owner's 401(k): the
 *  engine's spec and the one `contributionSpecs` lists for the table. */
function fixed401kSpec(
  owner: (typeof people)[number],
  amount: number,
  taxTreatment: "pre_tax" | "tax_free",
  accountOwnerPersonIds: number[],
) {
  const listed = {
    category: "401k" as const,
    name: owner.name,
    method: "fixed_annual" as const,
    value: amount,
    baseAnnual: amount,
    taxTreatment,
    ownerName: owner.name,
    personId: owner.id,
  };
  return {
    engine: {
      ...listed,
      salaryFraction: 0,
      employerShare: 1,
      personPayShare: 1,
      contributionAccountId:
        owner.id * 10 + (taxTreatment === "pre_tax" ? 0 : 1),
      account: paysInto(
        withAccountId(acct(`${owner.name} 401k`, "401k", 0, owner.id)),
      ),
    },
    listed: { ...listed, accountOwnerPersonIds },
  };
}

/** Two earners saving into their own 401(k)s with a 4% match: Ann sets
 *  $30,000, over the IRS limit, so the rest overflows to the projected
 *  brokerage; Bo sets $10,000 Traditional and $5,000 Roth. `boShared` lists
 *  Bo's Traditional spec as paying both owners' parts. */
export function cappedEarners(boShared = false) {
  const [ann, bo] = people;
  const specs = [
    fixed401kSpec(ann!, 30000, "pre_tax", [1]),
    fixed401kSpec(bo!, 10000, "pre_tax", boShared ? [1, 2] : [2]),
    fixed401kSpec(bo!, 5000, "tax_free", [2]),
  ];
  return {
    input: twoEarners(
      {},
      specs.map((s) => s.engine),
    ),
    contributionSpecs: specs.map((s) => s.listed),
  };
}

/** `projection.computeProjection`'s answer for one engine result. */
export function engineDataFor(
  result: ProjectionResult,
  contributionSpecs: object[] = [],
) {
  return {
    result,
    combinedSalary: 160000,
    people,
    realDefaults: {},
    dbSalaryOverrides: [],
    dbBudgetOverrides: [],
    primaryPersonId: 1,
    salaryByPerson: { 1: 90000, 2: 70000 },
    settings: {
      retirementAge: 57,
      endAge: 64,
      salaryAnnualIncrease: "0.02",
      annualInflation: "0",
      withdrawalRate: "0.04",
      rmdExcessHandling: "reinvest",
    },
    annualExpenses: 90000,
    decumulationExpenses: 90000,
    budgetProfileSummaries: [],
    contributionSpecs,
  };
}
