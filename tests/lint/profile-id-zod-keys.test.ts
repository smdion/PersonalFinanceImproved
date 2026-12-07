/**
 * A zod key that names a profile id (`profileId`, or any key ending in
 * `ProfileId`) takes `zId`, a row id, or `zInt4` where a stored 0 must still
 * be read. A bare `z.number()` lets 0, a negative id or one past an integer
 * column reach the reads. Today's exceptions are listed with a reason; the
 * list only shrinks, and a stale entry fails.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
/** Generated from the PostgreSQL schema: no zod there. */
const GENERATED = path.join(SRC, "lib/db/sqlite");

const PROFILE_ID_KEY = /(?:^p|P)rofileId$/;
const ID_TYPES = new Set(["zId", "zInt4"]);

/** `<file> <key>` → why it isn't `zId` or `zInt4` yet. */
const KNOWN: Record<string, string> = {
  "src/server/services/budget/active-summary.ts profileId":
    "the active budget summary's budget profile; zId needs a +1 size raise",
};

function* sources(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (full === GENERATED) continue;
    if (e.isDirectory()) yield* sources(full);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) yield full;
  }
}

/** The identifier a builder chain starts from (`z` in `z.number().int()`). */
function rootName(expr: ts.Expression): string | null {
  let node = expr;
  while (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node))
    node = node.expression;
  return ts.isIdentifier(node) ? node.text : null;
}

/** Each `<file> <key>` whose profile id is a zod type other than zId or
 *  zInt4 (`z.…`, or another `zName` field type). */
function looseProfileIds(file: string, text: string): string[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      PROFILE_ID_KEY.test(node.name.text)
    ) {
      const root = rootName(node.initializer);
      if (root && /^z(?:[A-Z]|$)/.test(root) && !ID_TYPES.has(root))
        found.push(`${file} ${node.name.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

describe("profile id zod keys", () => {
  const found = [...sources(SRC)].flatMap((full) =>
    looseProfileIds(
      path.relative(ROOT, full).split(path.sep).join("/"),
      fs.readFileSync(full, "utf8"),
    ),
  );

  it("take zId or zInt4, beyond the known ones", () => {
    expect(
      found.filter((f) => !(f in KNOWN)),
      "a profile id is zId (or zInt4 where a stored 0 must be read)",
    ).toEqual([]);
  });

  it("every known entry is still found", () => {
    expect(Object.keys(KNOWN).filter((k) => !found.includes(k))).toEqual([]);
  });

  it("finds a bare zod number, and passes zId and zInt4", () => {
    const text = [
      "const a = z.object({ salaryProfileId: z.number().int().optional() });",
      "const b = z.object({ profileId: zId, budgetProfileId: zInt4.nullable() });",
      "const c = { contributionProfileId: ids.contributionProfile };",
    ].join("\n");
    expect(looseProfileIds("x.ts", text)).toEqual(["x.ts salaryProfileId"]);
  });
});
