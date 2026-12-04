/**
 * Every number a mutation takes is bounded before it is written: a value
 * past its PostgreSQL column fails as a field error, never as a raw 22003.
 * The test walks each mutation's input schema (queries are not walked). A
 * numeric field (a number, or a string that holds one) is bounded when the
 * field refuses 1e300 (a whole-number field: 2147483648) or its object's
 * refinement refuses it at its key (fitsColumnsOf, so a key that names no
 * column of its table is found). UNBOUNDED_KNOWN only shrinks.
 */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import * as pg from "@/lib/db/schema-pg";
import { fitsColumnsOf } from "@/lib/db/column-bounds";
import { zDecimal, zId } from "@/lib/utils/zod-fields";

const HUGE_NUMBER = 1e300;
const HUGE_TEXT = "1e300";
/** One past what an integer column holds (PostgreSQL int4). */
const PAST_INTEGER = 2_147_483_648;

/** Held in a JSON column: no 22003, but no bound either. */
const HELD_IN_JSON = "held in JSON";
/** A whole number (an id, an order, a count) with no int4 bound: past an
 *  integer column it is a 22003. Each goes to zId or its own range. */
const PAST_INT4 = "whole number past int4";

const json = (procedure: string, paths: string[]) =>
  paths.map((p) => [`${procedure} ${p}`, HELD_IN_JSON] as const);
const salaryEntry = (procedure: string, at: string) =>
  json(
    procedure,
    [
      "additionalFedWithholding",
      "bonusMultiplier",
      "bonusOverride",
      "bonusPercent",
      "budgetPeriodsPerMonth",
      "extraPaycheckRouting.baseNetPayPerCheck",
      "extraPaycheckRouting.baseYear",
      "extraPaycheckRouting.rules[].splits[].pct",
      "extraPaycheckRouting.yearlyGrowth.value",
      "salary",
    ].map((p) => `${at}.${p}`),
  );
const contributionFields = (procedure: string) =>
  json(procedure, [
    "contributionActiveFields.contributionAccounts.employerMatchRate",
    "contributionActiveFields.contributionAccounts.employerMatchValue",
    "contributionActiveFields.contributionAccounts.employerMaxMatchPct",
    "contributionActiveFields.deductions.amountPerPeriod",
  ]);
const brackets = (table: string, fields: string[]) =>
  ["create", "update"].flatMap((verb) =>
    json(
      `settings.${table}.${verb}`,
      fields.map((f) => `brackets[].${f}`),
    ),
  );

/** Mutation fields with no bound today, by "<procedure> <path>": each is
 *  held in JSON or is a whole number past int4. */
const UNBOUNDED_KNOWN = new Map<string, string>([
  ...[
    "brokerage.createGoal priority",
    "brokerage.deleteGoal id",
    "brokerage.updateGoal id",
    "brokerage.updateGoal priority",
    "budget.deleteItem id",
    "budget.deleteProfile id",
    "budget.duplicateProfile itemAmountActiveFields[].colIndex",
    "budget.duplicateProfile itemAmountActiveFields[].itemId",
    "budget.duplicateProfile sourceProfileId",
    "budget.linkContributionAccount budgetItemId",
    "budget.linkContributionAccount contributionAccountId",
    "budget.linkToApi budgetItemId",
    "budget.moveItem id",
    "budget.removeColumn colIndex",
    "budget.renameColumn colIndex",
    "budget.renameProfile id",
    "budget.reorderItem id",
    "budget.setActiveProfile id",
    "budget.setMortgageItem budgetProfileId",
    "budget.setMortgageItem itemId",
    "budget.setMortgageItem loanId",
    "budget.unlinkContributionAccount budgetItemId",
    "budget.unlinkFromApi budgetItemId",
    "budget.updateItemAmount colIndex",
    "budget.updateItemAmount id",
    "budget.updateItemAmount selection.contribution",
    "budget.updateItemAmount selection.salary",
    "budget.updateItemAmounts selection.contribution",
    "budget.updateItemAmounts selection.salary",
    "budget.updateItemAmounts updates[].colIndex",
    "budget.updateItemAmounts updates[].id",
    "budget.updateItemEssential id",
    "contribution.accounts.create allocationPriority",
    "contribution.accounts.create jobId",
    "contribution.accounts.create performanceAccountId",
    "contribution.accounts.create personId",
    "contribution.accounts.delete id",
    "contribution.accounts.setActive id",
    "contribution.accounts.setPriorYearAmount id",
    "contribution.accounts.update allocationPriority",
    "contribution.accounts.update id",
    "contribution.accounts.update jobId",
    "contribution.accounts.update performanceAccountId",
    "contribution.accounts.update personId",
    "contributionProfile.duplicate sourceProfileId",
    "debts.create ownerPersonId",
    "debts.create sortOrder",
    "debts.delete id",
    "debts.markPaidOff id",
    "debts.update id",
    "debts.update ownerPersonId",
    "debts.update sortOrder",
    "historical.upsertSalary personId",
    "investments.checkStandIn securityId",
    "investments.clearUserFacts securityId",
    "investments.confirmStandIn securityId",
    "investments.deleteHoldingPeriod id",
    "investments.findStandIn securityId",
    "investments.linkCompositionBucket assetClassId",
    "investments.rejectStandIn securityId",
    "investments.saveHoldingPeriod id",
    "investments.saveHoldingPeriod performanceAccountId",
    "investments.saveHoldingPeriod weights[].securityId",
    "investments.setUserFacts securityId",
    "jobs.create personId",
    "jobs.delete id",
    "jobs.update id",
    "jobs.update personId",
    "mortgage.mortgageExtraPayments.create loanId",
    "mortgage.mortgageExtraPayments.delete id",
    "mortgage.mortgageExtraPayments.update id",
    "mortgage.mortgageExtraPayments.update loanId",
    "mortgage.mortgageLoans.create refinancedFromId",
    "mortgage.mortgageLoans.delete id",
    "mortgage.mortgageLoans.update id",
    "mortgage.mortgageLoans.update refinancedFromId",
    "mortgage.mortgageWhatIfScenarios.create loanId",
    "mortgage.mortgageWhatIfScenarios.create refinanceTerm",
    "mortgage.mortgageWhatIfScenarios.create sortOrder",
    "mortgage.mortgageWhatIfScenarios.delete id",
    "mortgage.mortgageWhatIfScenarios.update id",
    "mortgage.mortgageWhatIfScenarios.update loanId",
    "mortgage.mortgageWhatIfScenarios.update refinanceTerm",
    "mortgage.mortgageWhatIfScenarios.update sortOrder",
    "netWorth.portfolioSnapshots.create accounts[].ownerPersonId",
    "netWorth.portfolioSnapshots.create accounts[].performanceAccountId",
    "netWorth.portfolioSnapshots.createAccount ownerPersonId",
    "netWorth.portfolioSnapshots.createAccount performanceAccountId",
    "netWorth.portfolioSnapshots.createAccount snapshotId",
    "netWorth.portfolioSnapshots.delete id",
    "netWorth.portfolioSnapshots.updateAccount id",
    "netWorth.portfolioSnapshots.updateAccount ownerPersonId",
    "paycheck.deductions.create jobId",
    "paycheck.deductions.delete id",
    "paycheck.deductions.update id",
    "paycheck.deductions.update jobId",
    "paycheck.earnings.create jobId",
    "paycheck.earnings.delete id",
    "paycheck.earnings.update id",
    "paycheck.earnings.update jobId",
    "people.delete id",
    "people.setSpouse id",
    "people.setSpouse spousePersonId",
    "people.update id",
    "performance.annotateAccount id",
    "performance.batchUpdateAccounts accounts[].id",
    "performance.createAccount performanceAccountId",
    "performance.performanceAccounts.create displayOrder",
    "performance.performanceAccounts.create ownerPersonId",
    "performance.performanceAccounts.delete id",
    "performance.performanceAccounts.update displayOrder",
    "performance.performanceAccounts.update id",
    "performance.performanceAccounts.update ownerPersonId",
    "performance.updateAccount id",
    "performance.updateAnnual id",
    "performance.updateCostBasis performanceAccountId",
    "projection.relocationScenarios.delete id",
    "projection.relocationScenarios.save id",
    "projection.updateGlidePathAllocations entries[].age",
    "retirement.retirementBudgetOverrides.create personId",
    "retirement.retirementBudgetOverrides.delete id",
    "retirement.retirementBudgetOverrides.update id",
    "retirement.retirementBudgetOverrides.update personId",
    "retirement.retirementProfilePeople.upsertHouseholdFields profileId",
    "retirement.retirementProfilePeople.upsertPerson personId",
    "retirement.retirementProfilePeople.upsertPerson profileId",
    "retirement.retirementProfiles.delete id",
    "retirement.retirementProfiles.duplicate sourceProfileId",
    "retirement.retirementProfiles.update id",
    "retirement.retirementSalaryOverrides.create contributionProfileId",
    "retirement.retirementSalaryOverrides.create personId",
    "retirement.retirementSalaryOverrides.create salaryProfileId",
    "retirement.retirementSalaryOverrides.delete id",
    "retirement.retirementSalaryOverrides.update contributionProfileId",
    "retirement.retirementSalaryOverrides.update id",
    "retirement.retirementSalaryOverrides.update personId",
    "retirement.retirementSalaryOverrides.update salaryProfileId",
    "retirement.retirementSettings.upsert personId",
    "retirement.retirementSettings.upsert profileId",
    "retirement.retirementSettings.upsert rmdExcessTargetPerformanceAccountId",
    "retirement.retirementSettings.upsertPersonRaiseRate personId",
    "retirement.retirementSettings.upsertPersonRaiseRate profileId",
    "retirement.returnRates.delete id",
    "retirement.returnRates.upsert age",
    "salaryProfile.create salaries.extraPaycheckRouting.rules[].splits[].goalId",
    "salaryProfile.duplicate sourceProfileId",
    "salaryProfile.patchEntry fields.extraPaycheckRouting.rules[].splits[].goalId",
    "salaryProfile.update salaries.extraPaycheckRouting.rules[].splits[].goalId",
    "savings.allocationOverrides.delete goalId",
    "savings.allocationOverrides.upsert goalId",
    "savings.allocationOverrides.upsertMonth allocations[].goalId",
    "savings.allocationOverrides.upsertMonthRange allocations[].goalId",
    "savings.convertBudgetItemToGoal budgetItemId",
    "savings.convertGoalToBudgetItem goalId",
    "savings.extraPaycheckRouting.save jobId",
    "savings.extraPaycheckRouting.save rules[].splits[].goalId",
    "savings.extraPaycheckRouting.saveGrowth jobId",
    "savings.extraPaycheckRouting.saveOverride jobId",
    "savings.extraPaycheckRouting.saveOverride splits[].goalId",
    "savings.extraPaycheckRouting.setEnabled jobId",
    "savings.goalProfileAllocations.resetAllToZero profileId",
    "savings.goalProfileAllocations.upsert goalId",
    "savings.goalProfileAllocations.upsert profileId",
    "savings.linkGoalToApi goalId",
    "savings.linkReimbursementCategory goalId",
    "savings.lockInAllocationPercent contributionProfileId",
    "savings.lockInAllocationPercent goalId",
    "savings.lockInAllocationPercent profileId",
    "savings.lockInAllocationPercent salaryProfileId",
    "savings.lockInAllocationPercent selection.contribution",
    "savings.lockInAllocationPercent selection.salary",
    "savings.plannedTransactions.create goalId",
    "savings.plannedTransactions.create recurrenceMonths",
    "savings.plannedTransactions.delete id",
    "savings.plannedTransactions.settle plannedTxId",
    "savings.plannedTransactions.settleMany occurrences[].plannedTxId",
    "savings.plannedTransactions.update goalId",
    "savings.plannedTransactions.update id",
    "savings.plannedTransactions.update recurrenceMonths",
    "savings.pushContributionsToApi goalId",
    "savings.recalculateAllocation contributionProfileId",
    "savings.recalculateAllocation goalId",
    "savings.recalculateAllocation profileId",
    "savings.recalculateAllocation salaryProfileId",
    "savings.recalculateAllocation selection.contribution",
    "savings.recalculateAllocation selection.salary",
    "savings.savingsGoals.create parentGoalId",
    "savings.savingsGoals.create priority",
    "savings.savingsGoals.create targetMonths",
    "savings.savingsGoals.delete id",
    "savings.savingsGoals.update id",
    "savings.savingsGoals.update parentGoalId",
    "savings.savingsGoals.update priority",
    "savings.savingsGoals.update targetMonths",
    "savings.transfers.create fromGoalId",
    "savings.transfers.create recurrenceMonths",
    "savings.transfers.create toGoalId",
    "savings.unlinkGoalFromApi goalId",
    "settings.contributionLimits.delete id",
    "settings.contributionLimits.resetToShipped id",
    "settings.contributionLimits.update id",
    "settings.fplByHousehold.delete id",
    "settings.fplByHousehold.resetToShipped id",
    "settings.fplByHousehold.update id",
    "settings.irmaaBrackets.delete id",
    "settings.irmaaBrackets.resetToShipped id",
    "settings.irmaaBrackets.update id",
    "settings.ltcgBrackets.delete id",
    "settings.ltcgBrackets.resetToShipped id",
    "settings.ltcgBrackets.update id",
    "settings.scenarios.activate id",
    "settings.scenarios.create budgetProfileId",
    "settings.scenarios.create contributionProfileId",
    "settings.scenarios.create retirementProfileId",
    "settings.scenarios.create salaryProfileId",
    "settings.scenarios.delete id",
    "settings.scenarios.update budgetProfileId",
    "settings.scenarios.update contributionProfileId",
    "settings.scenarios.update id",
    "settings.scenarios.update retirementProfileId",
    "settings.scenarios.update salaryProfileId",
    "settings.taxBrackets.delete id",
    "settings.taxBrackets.resetToShipped id",
    "settings.taxBrackets.update id",
    "settings.taxData.confirm id",
    "settings.taxDataSync.approve dataVersion",
    "settings.taxDataSync.dismiss dataVersion",
    "simplefin.mergeReaddedAccount copyId",
    "simplefin.mergeReaddedAccount keepId",
    "simplefin.setAccountIncluded id",
    "simplefin.setAccountMapping id",
    "simplefin.setAccountMapping performanceAccountId",
    "simplefin.setLoanLink id",
    "simplefin.setLoanLink loanId",
    "sync.moveBudgetItemToApiGroup budgetItemId",
    "sync.renameBudgetItemApiName budgetItemId",
    "sync.renameBudgetItemToApi budgetItemId",
    "sync.renameSavingsGoalApiName goalId",
    "sync.renameSavingsGoalToApi goalId",
    "sync.resyncPortfolioPush snapshotId",
    "sync.setLinkedColumn columnIndex",
    "sync.setLinkedProfile profileId",
    "sync.updateAccountMappings mappings[].assetId",
    "sync.updateAccountMappings mappings[].debtId",
    "sync.updateAccountMappings mappings[].loanId",
    "sync.updateAccountMappings mappings[].performanceAccountId",
    "taxBuckets.batchUpdateRothBasis entries[].ownerPersonId",
    "taxBuckets.batchUpdateRothBasis entries[].performanceAccountId",
    "taxBuckets.updateRothBasis ownerPersonId",
    "taxBuckets.updateRothBasis performanceAccountId",
    "taxBuckets.updateSeparationDate performanceAccountId",
    "utilities.deleteReading id",
    "utilities.updateReading id",
    "utilities.updateService id",
    "utilities.updateService sortOrder",
    "utilities.upsertReading serviceId",
    "utilities.upsertService sortOrder",
    "version.delete id",
    "version.restore id",
  ].map((p) => [p, PAST_INT4] as const),
  ...json("budget.duplicateProfile", ["itemAmountActiveFields[].amount"]),
  ...contributionFields("contributionProfile.create"),
  ...contributionFields("contributionProfile.update"),
  ...json("contributionProfile.setAccountActiveFields", [
    "fields.contributionValue",
    "fields.employerMatchRate",
    "fields.employerMatchValue",
    "fields.employerMaxMatchPct",
  ]),
  ...json("contributionProfile.setDeductionActiveFields", [
    "fields.amountPerPeriod",
  ]),
  ...json("projection.relocationScenarios.save", [
    "params.currentBudgetColumn",
    "params.currentContributionProfileId",
    "params.currentProfileId",
    "params.largePurchases[].downPaymentPercent",
    "params.largePurchases[].loanRate",
    "params.largePurchases[].loanTermYears",
    "params.relocationBudgetColumn",
    "params.relocationContributionProfileId",
    "params.relocationProfileId",
    "params.yearAdjustments[].budgetColumn",
    "params.yearAdjustments[].profileId",
  ]),
  ...json("projection.updateAssetClassOverrides", [
    "[].id",
    "[].meanReturn",
    "[].stdDev",
  ]),
  ...salaryEntry("salaryProfile.create", "salaries"),
  ...salaryEntry("salaryProfile.update", "salaries"),
  ...salaryEntry("salaryProfile.patchEntry", "fields"),
  ...json("settings.appSettings.upsert", ["value"]),
  ...["create", "update"].flatMap((verb) =>
    json(
      `settings.fplByHousehold.${verb}`,
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `amounts.${n}`),
    ),
  ),
  ...brackets("irmaaBrackets", ["annualSurcharge", "magiThreshold"]),
  ...brackets("ltcgBrackets", ["rate", "threshold"]),
  ...brackets("taxBrackets", ["baseWithholding", "rate", "threshold"]),
]);

/** A field that takes a number, or a string only when it holds one. */
function numericSample(field: z.ZodType): number | string | null {
  if (field.safeParse(1).success)
    return field.safeParse(1.5).success ? HUGE_NUMBER : PAST_INTEGER;
  if (field.safeParse("1").success && !field.safeParse("abc").success)
    return HUGE_TEXT;
  return null;
}

/** A refinement run on a value of any shape. */
type Refinement = { _zod: { check(payload: z.core.ParsePayload): unknown } };

/** Whether one of the object's own refinements refuses `value` at `key`. */
function objectRefuses(object: z.ZodObject, key: string, value: unknown) {
  const checks: readonly Refinement[] = object.def.checks ?? [];
  return checks.some((check) => {
    const payload: z.core.ParsePayload = {
      value: { [key]: value },
      issues: [],
    };
    try {
      void check._zod.check(payload);
    } catch {
      return false;
    }
    return payload.issues.some((issue) => issue.path?.[0] === key);
  });
}

/** A text field over a numeric column (its object bounds the key) that
 *  takes text holding no number, which PostgreSQL refuses raw (22P02). */
function takesTextForNumber(object: z.ZodObject, key: string, field: unknown) {
  const text = field as z.ZodType;
  return (
    text.safeParse("abc").success &&
    objectRefuses(object, key, HUGE_TEXT) &&
    !objectRefuses(object, key, "abc")
  );
}

/** The schemas a wrapper holds (optional, nullable, default, pipe, …). */
function inner(schema: z.ZodType): z.ZodType[] {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodPrefault ||
    schema instanceof z.ZodReadonly ||
    schema instanceof z.ZodCatch ||
    schema instanceof z.ZodNonOptional
  )
    return [schema.unwrap() as z.ZodType];
  if (schema instanceof z.ZodPipe) return [schema.in as z.ZodType];
  if (schema instanceof z.ZodLazy) return [schema.unwrap() as z.ZodType];
  if (schema instanceof z.ZodArray) return [schema.element as z.ZodType];
  if (schema instanceof z.ZodRecord) return [schema.valueType as z.ZodType];
  if (schema instanceof z.ZodUnion)
    return schema.options.map((o) => o as z.ZodType);
  if (schema instanceof z.ZodIntersection)
    return [schema.def.left as z.ZodType, schema.def.right as z.ZodType];
  return [];
}

/** The unbounded numeric fields under `schema`, as dotted paths. */
function unbounded(schema: z.ZodType, at: string, seen: Set<z.ZodType>) {
  if (seen.has(schema)) return [];
  seen.add(schema);
  const found: string[] = [];
  if (schema instanceof z.ZodObject) {
    for (const [key, field] of Object.entries(schema.shape)) {
      const path = at ? `${at}.${key}` : key;
      const sample = numericSample(field as z.ZodType);
      if (sample === null && takesTextForNumber(schema, key, field)) {
        found.push(path);
        continue;
      }
      if (sample === null) {
        found.push(...unbounded(field as z.ZodType, path, seen));
        continue;
      }
      const bounded =
        !(field as z.ZodType).safeParse(sample).success ||
        objectRefuses(schema, key, sample);
      if (!bounded) found.push(path);
    }
    return found;
  }
  const path = schema instanceof z.ZodArray ? `${at}[]` : at;
  for (const child of inner(schema))
    found.push(...unbounded(child, path, seen));
  return found;
}

async function unboundedFields(): Promise<string[]> {
  const { appRouter } = await import("@/server/routers");
  const procedures: Record<string, unknown> = appRouter._def.procedures;
  const found: string[] = [];
  for (const [name, procedure] of Object.entries(procedures)) {
    const { type, inputs } = (
      procedure as { _def: { type: string; inputs: z.ZodType[] } }
    )._def;
    if (type !== "mutation") continue;
    for (const input of inputs)
      for (const path of new Set(unbounded(input, "", new Set())))
        found.push(`${name} ${path || "(input)"}`);
  }
  return [...new Set(found)].sort();
}

describe("every numeric mutation input is bounded", () => {
  it("each numeric field refuses a value past its column, or is listed", async () => {
    const found = await unboundedFields();
    expect(
      found.filter((f) => !UNBOUNDED_KNOWN.has(f)),
      "bound it to its column (zDecimalFor, fitsColumnsOf), or to what it holds",
    ).toEqual([]);
    expect(
      [...UNBOUNDED_KNOWN.keys()].filter((f) => !found.includes(f)),
      "now bounded: remove it from UNBOUNDED_KNOWN",
    ).toEqual([]);
  }, 120_000);

  it("finds a field that is not bounded, and passes one that is", () => {
    const loose = z.object({ amount: z.string().refine((v) => !isNaN(+v)) });
    expect(unbounded(loose, "", new Set())).toEqual(["amount"]);
    const held = loose.superRefine((input, ctx) => {
      if (Number(input.amount) > 1e12)
        ctx.addIssue({ code: "custom", message: "big", path: ["amount"] });
    });
    expect(unbounded(held, "", new Set())).toEqual([]);
    const capped = z.object({ n: z.number().max(5) });
    expect(unbounded(capped, "", new Set())).toEqual([]);
    const ids = z.object({ loose: z.number().int(), id: zId });
    expect(unbounded(ids, "", new Set())).toEqual(["loose"]);
  });

  it("finds a key fitsColumnsOf skips: one that names no column", () => {
    const debt = (key: string) =>
      z.object({ [key]: zDecimal }).superRefine(fitsColumnsOf(pg.debts));
    expect(unbounded(debt("balance"), "", new Set())).toEqual([]);
    expect(unbounded(debt("balanceDue"), "", new Set())).toEqual([
      "balanceDue",
    ]);
  });

  it("finds a text field over a numeric column that takes any text", () => {
    const text = z
      .object({ balance: z.string() })
      .superRefine(fitsColumnsOf(pg.debts));
    expect(unbounded(text, "", new Set())).toEqual(["balance"]);
  });
});
