/**
 * An update keeps what the client leaves out: no field of an update
 * mutation's input (UPDATE_NAME) carries a zod default, which would
 * write its value over the stored one. Build an update's input with
 * `updateInputOf(create)`, which unwraps create's defaults.
 */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { updateInputOf } from "@/lib/utils/zod-fields";

/** A procedure that writes over a stored row: update, patch, upsert, save or set, as a name's
 *  start or a later word (batchUpdateAccounts). */
const UPDATE_NAME = /^(update|patch|upsert|save|set)|(Update|Patch|Upsert)/;

/** Defaulted fields that reset nothing, by "<procedure> <field>", each with its reason. */
const KEPT_DEFAULTS = new Map<string, string>([
  [
    "investments.saveHoldingPeriod subKey",
    "null is a whole account's only value; a split account that leaves it out is refused",
  ],
]);

/** The schemas a field wrapper holds; a default is reported, not unwrapped. */
function unwrap(schema: z.ZodType): z.ZodType | null {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodReadonly
  )
    return schema.unwrap() as z.ZodType;
  if (schema instanceof z.ZodPipe) return schema.in as z.ZodType;
  return null;
}

function hasDefault(field: z.ZodType): boolean {
  for (let at: z.ZodType | null = field; at; at = unwrap(at))
    if (at instanceof z.ZodDefault || at instanceof z.ZodPrefault) return true;
  return false;
}

/** The top-level input fields that carry a default, by name. */
export function defaultedFields(input: z.ZodType): string[] {
  let object: z.ZodType | null = input;
  while (object && !(object instanceof z.ZodObject)) object = unwrap(object);
  if (!object) return [];
  return Object.entries((object as z.ZodObject).shape)
    .filter(([, field]) => hasDefault(field as z.ZodType))
    .map(([key]) => key);
}

async function defaultedUpdateFields(): Promise<string[]> {
  const { appRouter } = await import("@/server/routers");
  const procedures: Record<string, unknown> = appRouter._def.procedures;
  const found: string[] = [];
  for (const [name, procedure] of Object.entries(procedures)) {
    const { type, inputs } = (
      procedure as { _def: { type: string; inputs: z.ZodType[] } }
    )._def;
    if (type !== "mutation" || !UPDATE_NAME.test(name.split(".").pop() ?? ""))
      continue;
    for (const input of inputs)
      for (const key of defaultedFields(input)) found.push(`${name} ${key}`);
  }
  return found.sort();
}

describe("no update mutation resets a field the client left out", () => {
  it("no update input field carries a default", async () => {
    const found = await defaultedUpdateFields();
    expect(
      found.filter((f) => !KEPT_DEFAULTS.has(f)),
      "build the update's input with updateInputOf(create)",
    ).toEqual([]);
    expect(
      [...KEPT_DEFAULTS.keys()].filter((f) => !found.includes(f)),
      "no longer defaulted: remove it from KEPT_DEFAULTS",
    ).toEqual([]);
  }, 120_000);

  it("finds a default, through optional and a refinement, and passes updateInputOf", () => {
    const create = z.object({
      name: z.string(),
      kept: z.boolean().default(true),
      wrapped: z.number().default(0).optional(),
    });
    expect(defaultedFields(create)).toEqual(["kept", "wrapped"]);
    expect(defaultedFields(create.superRefine(() => {}))).toEqual([
      "kept",
      "wrapped",
    ]);
    expect(defaultedFields(updateInputOf(create))).toEqual(["wrapped"]);
  });
});
