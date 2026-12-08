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

const json = (procedure: string, paths: string[]) =>
  paths.map((p) => [`${procedure} ${p}`, HELD_IN_JSON] as const);

/** Mutation fields with no bound today, by "<procedure> <path>", each held
 *  in a JSON column. A whole number goes to zId (a row id) or zInt4. */
const UNBOUNDED_KNOWN = new Map<string, string>([
  ...json("settings.appSettings.upsert", ["value"]),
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
      "bound it to its column (zDecimalFor, fitsColumnsOf, zId, zInt4), or to what it holds",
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
