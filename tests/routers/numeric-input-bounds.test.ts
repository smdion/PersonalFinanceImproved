/**
 * Every number a mutation takes is bounded before it is written: a value
 * past its PostgreSQL column fails as a field error, never as a raw 22003.
 * The test walks each mutation's input schema. A numeric field (a number,
 * or a string that holds one) is bounded when the field refuses 1e300 or
 * its object's refinement refuses it at its key (fitsColumnsOf, so a key
 * that names no column of its table is found). UNBOUNDED_KNOWN only shrinks.
 */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import * as pg from "@/lib/db/schema-pg";
import { fitsColumnsOf } from "@/lib/db/column-bounds";
import { zDecimal } from "@/lib/utils/zod-fields";

const HUGE_NUMBER = 1e300;
const HUGE_TEXT = "1e300";

/** Held in a JSON column: no 22003, but no bound either. */
const HELD_IN_JSON = "held in JSON";
/** A row id as z.number(): a value past an integer column is a 22003. */
const ROW_ID = "row id";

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
 *  held in JSON or is a row id. */
const UNBOUNDED_KNOWN = new Map<string, string>([
  ...[
    "assets.deleteHomeImprovement id",
    "assets.deleteOtherAsset id",
    "assets.deletePropertyTax id",
    "assets.updateHomeImprovement id",
    "assets.upsertPropertyTax loanId",
    "budget.addColumn profileId",
    "budget.createItem profileId",
    "budget.removeColumn profileId",
    "budget.renameColumn profileId",
    "budget.reorderCategory profileId",
    "budget.setSyncDirection budgetItemId",
    "budget.updateCategoryEssential profileId",
    "budget.updateColumnMonths profileId",
    "contributionProfile.delete id",
    "contributionProfile.setAccountActiveFields accountId",
    "contributionProfile.setAccountActiveFields profileId",
    "contributionProfile.setActive id",
    "contributionProfile.setDeductionActiveFields deductionId",
    "contributionProfile.setDeductionActiveFields profileId",
    "contributionProfile.update id",
    "salaryProfile.delete id",
    "salaryProfile.patchEntry id",
    "salaryProfile.patchEntry jobId",
    "salaryProfile.removeEntry id",
    "salaryProfile.removeEntry jobId",
    "salaryProfile.setActive id",
    "salaryProfile.update id",
    "savings.convertGoalToBudgetItem profileId",
  ].map((p) => [p, ROW_ID] as const),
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
  if (field.safeParse(1).success) return HUGE_NUMBER;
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
