/**
 * A query's input is one some page sends (CI blocks on this). It reads every
 * call app code outside `src/server/` makes to a query (`useQuery`,
 * `useSuspenseQuery`, `prefetch`, `fetch`, `ensureData`) and fails when:
 *
 * 1. a query declares an input, app code calls it, and no call sends one;
 * 2. the behavior baseline (tests/baseline/procedures.ts) calls a query with
 *    an input other than `none`, and no page call sends one: the baseline
 *    then records a call no page makes, and not the one the pages make.
 *
 * A query no app code calls is out of scope. Today's cases are listed in
 * KNOWN with a reason; that list only shrinks, and a stale entry fails.
 *
 * Usage: tsx scripts/check-unsent-inputs.ts
 */
import * as fs from "fs";
import * as path from "path";
import ts from "typescript";
import { fileURLToPath } from "url";
import { readRouterCatalog } from "./gen-api-docs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const SERVER = path.join(SRC, "server");
const BASELINE_PROCEDURES = path.join(ROOT, "tests/baseline/procedures.ts");

/** The client methods whose first argument is the input sent. */
const SENDING_METHODS = new Set([
  "useQuery",
  "useSuspenseQuery",
  "prefetch",
  "fetch",
  "ensureData",
]);

/** Queries this check flags today, each with its reason (shrink-only). */
export const KNOWN: Record<string, string> = {
  "budget.listApiCategories":
    "its optional `service` names a budget app other than the active one; no page sends it",
};

/** One call of a query by app code. */
export type QueryCall = { path: string; sendsInput: boolean; where: string };

/** The `a.b.c` a property chain names, its root identifier left out. */
function chainPath(expr: ts.Expression): string | null {
  const names: string[] = [];
  let node = expr;
  while (ts.isPropertyAccessExpression(node)) {
    names.unshift(node.name.text);
    node = node.expression;
  }
  return names.length > 0 ? names.join(".") : null;
}

/** Every call of a query in `queries` that one source file makes. */
export function queryCalls(
  file: string,
  text: string,
  queries: ReadonlySet<string>,
): QueryCall[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const calls: QueryCall[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      SENDING_METHODS.has(node.expression.name.text)
    ) {
      const procedure = chainPath(node.expression.expression);
      if (procedure && queries.has(procedure)) {
        const first = node.arguments[0];
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        calls.push({
          path: procedure,
          sendsInput:
            first !== undefined &&
            !(ts.isIdentifier(first) && first.text === "undefined"),
          where: `${file}:${line + 1}`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return calls;
}

/** The queries the behavior baseline calls with an input other than `none`. */
export function baselineInputPaths(text: string): Set<string> {
  const sf = ts.createSourceFile(
    BASELINE_PROCEDURES,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const paths = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      let procedure: string | undefined;
      let input: ts.Expression | undefined;
      for (const p of node.properties) {
        if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name)) continue;
        if (p.name.text === "path" && ts.isStringLiteral(p.initializer))
          procedure = p.initializer.text;
        if (p.name.text === "input") input = p.initializer;
      }
      const none = input && ts.isIdentifier(input) && input.text === "none";
      if (procedure && input && !none) paths.add(procedure);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return paths;
}

/** Each query flagged, with what is wrong: queries that take an input no page
 *  sends, and baseline calls with an input no page sends. */
export function unsentInputs(
  takesInput: ReadonlyMap<string, boolean>,
  calls: readonly QueryCall[],
  baselineInputs: ReadonlySet<string>,
): Map<string, string> {
  const byPath = new Map<string, QueryCall[]>();
  for (const c of calls) byPath.set(c.path, [...(byPath.get(c.path) ?? []), c]);
  const flagged = new Map<string, string>();
  for (const [procedure, sites] of byPath) {
    if (sites.some((s) => s.sendsInput)) continue;
    const where = sites.map((s) => s.where).join(", ");
    if (takesInput.get(procedure))
      flagged.set(
        procedure,
        `${procedure} takes an input that no page sends (${where}): drop the input, or send it`,
      );
    else if (baselineInputs.has(procedure))
      flagged.set(
        procedure,
        `tests/baseline/procedures.ts calls ${procedure} with an input no page sends (${where}): record the call the pages make`,
      );
  }
  return flagged;
}

function* appSources(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (full === SERVER) continue;
    if (e.isDirectory()) yield* appSources(full);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) yield full;
  }
}

/** The problems today's tree has, KNOWN applied. */
export function treeProblems(): string[] {
  const catalog = readRouterCatalog(path.join(SERVER, "routers")).filter(
    (e) => e.kind === "query",
  );
  const takesInput = new Map(catalog.map((e) => [e.path, e.takesInput]));
  const queries = new Set(takesInput.keys());
  const calls = [...appSources(SRC)].flatMap((file) =>
    queryCalls(
      path.relative(ROOT, file),
      fs.readFileSync(file, "utf8"),
      queries,
    ),
  );
  const flagged = unsentInputs(
    takesInput,
    calls,
    baselineInputPaths(fs.readFileSync(BASELINE_PROCEDURES, "utf8")),
  );
  const problems = [...flagged]
    .filter(([procedure]) => !(procedure in KNOWN))
    .map(([, problem]) => problem);
  for (const procedure of Object.keys(KNOWN))
    if (!flagged.has(procedure))
      problems.push(
        `${procedure} is in KNOWN but no longer flagged: remove it`,
      );
  return problems.sort();
}

function main(): void {
  const problems = treeProblems();
  if (problems.length > 0) {
    console.error(`FAIL: unsent query inputs\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(
    `PASS: every query input is one a page sends (${Object.keys(KNOWN).length} known).`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
