/**
 * RULES § Pure Business Logic Boundary, rule 3: every pure function gets a
 * unit test. Every module under src/lib/pure with a runtime export is
 * imported by at least one test file (`*.test.ts`, `*.test.tsx`) by its
 * `@/lib/pure/…` path. UNTESTED_KNOWN holds today's modules that no test
 * file imports; it only shrinks.
 */
import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../..");
const PURE = path.join(ROOT, "src/lib/pure");
const TESTS = path.join(ROOT, "tests");
const SKIP_DIRS = new Set(["node_modules", "__baseline__", "__sync__"]);

/** A line that exports a value, not only a type. */
const RUNTIME_EXPORT =
  /^export (?:default |async )?(?:function|const|let|class|enum)\b|^export (?:\*|\{)/m;
/** A static or dynamic import of a pure module by its alias path. */
const PURE_IMPORT = /(?:from |import\()["']@\/lib\/pure\/([^"']+)["']/g;

/** Pure modules with a runtime export that no test file imports. Delete a
 *  line when its module gets a test; never add one. */
const UNTESTED_KNOWN = [
  "accounts/brokerage-ramp.ts",
  "accounts/category-side.ts",
  "accounts/no-holdings.ts",
  "accounts/portfolio-labels.ts",
  "advice/milestones/custom-goals.ts",
  "advice/milestones/financial-order-of-operations.ts",
  "advice/milestones/habits.ts",
  "advice/milestones/journey.ts",
  "advice/milestones/milestones.types.ts",
  "advice/milestones/wealth.ts",
  "advice/report/index.ts",
  "budget/active-profile.ts",
  "contributions/account-type-snapshots.ts",
  "contributions/already-in.ts",
  "contributions/annual-additions.ts",
  "contributions/cap-contributions.ts",
  "contributions/ira-compensation.ts",
  "contributions/joint-accounts.ts",
  "contributions/retirement-contributions.ts",
  "contributions/roth-ira-advice.ts",
  "contributions/spec-account.ts",
  "contributions/this-year-amounts.ts",
  "debts/debt-balance.ts",
  "engine/contribution-projection.ts",
  "engine/conversion-categories.ts",
  "engine/conversion-irmaa-cap.ts",
  "engine/conversion-room.ts",
  "engine/draw-cost.ts",
  "engine/gap-year-draw.ts",
  "engine/gap-year-need.ts",
  "engine/gross-up-search.ts",
  "engine/input-validation.ts",
  "engine/price-level.ts",
  "engine/projection-year-handlers/accumulation-year.ts",
  "engine/projection-year-handlers/context.ts",
  "engine/projection-year-handlers/contribution-credits.ts",
  "engine/projection-year-handlers/contribution-slots.ts",
  "engine/projection-year-handlers/contribution-target.ts",
  "engine/projection-year-handlers/decumulation-income.ts",
  "engine/projection-year-handlers/decumulation-row.ts",
  "engine/projection-year-handlers/decumulation-year.ts",
  "engine/projection-year-handlers/gap-year-saving.ts",
  "engine/projection-year-handlers/goal-draws.ts",
  "engine/projection-year-handlers/pre-year-setup.ts",
  "engine/projection-year-handlers/rate-ceiling.ts",
  "engine/projection-year-handlers/rmd-step.ts",
  "engine/projection-year-handlers/state.ts",
  "engine/projection-year-handlers/stated-need.ts",
  "engine/projection-year-handlers/tax-settlement.ts",
  "engine/projection-year-handlers/tax-year-settlement.ts",
  "engine/projection-year-handlers/working-year-flows.ts",
  "engine/projection-year-handlers/year-contributions.ts",
  "engine/projection-year-handlers/year-deduction.ts",
  "engine/projection-year-handlers/year-draws.ts",
  "engine/projection-year-handlers/year-end-accounts.ts",
  "engine/projection-year-handlers/year-end-rows.ts",
  "engine/projection-year-handlers/year-end.ts",
  "engine/projection-year-handlers/year-need.ts",
  "engine/projection-year-handlers/year-rmd-qcd.ts",
  "engine/projection-year-handlers/year-tax-tables.ts",
  "engine/types/overrides.schema.ts",
  "engine/withdrawal-routing/draw-start.ts",
  "engine/withdrawal-routing/roth-bracket-overlay.ts",
  "engine/withdrawal-routing/split-shares.ts",
  "household/what-if.schema.ts",
  "investments/annual-rollups.ts",
  "net-worth/short-day.ts",
  "net-worth/year-end-targeting.schema.ts",
  "paycheck/additional-medicare.ts",
  "paycheck/bonus-check.ts",
  "paycheck/bonus.ts",
  "paycheck/check-withholding.ts",
  "paycheck/input-warnings.ts",
  "retirement/strategy-spending.ts",
  "simulation/trial-run.ts",
];

function* walk(
  dir: string,
  keep: (name: string) => boolean,
): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(full, keep);
    } else if (keep(e.name)) yield full;
  }
}

/** Each pure module with a runtime export, relative to src/lib/pure. */
function pureModules(): string[] {
  return [...walk(PURE, (n) => n.endsWith(".ts") && !n.endsWith(".d.ts"))]
    .filter((f) => RUNTIME_EXPORT.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(PURE, f).split(path.sep).join("/"))
    .sort();
}

/** The pure modules the test files import, as `<path>.ts` (and as
 *  `<path>/index.ts`, for a folder's index module). */
function importedByTests(): Set<string> {
  const imported = new Set<string>();
  for (const f of walk(TESTS, (n) => /\.test\.tsx?$/.test(n))) {
    for (const [, spec] of fs.readFileSync(f, "utf8").matchAll(PURE_IMPORT)) {
      imported.add(`${spec}.ts`);
      imported.add(`${spec}/index.ts`);
    }
  }
  return imported;
}

describe("pure modules have tests", () => {
  const imported = importedByTests();
  const untested = pureModules().filter((m) => !imported.has(m));

  it("a pure module with a runtime export is imported by a test file", () => {
    const known = new Set(UNTESTED_KNOWN);
    expect(
      untested.filter((m) => !known.has(m)),
      "write a test that imports it",
    ).toEqual([]);
  });

  it("UNTESTED_KNOWN lists only modules that no test file imports", () => {
    const now = new Set(untested);
    expect(
      UNTESTED_KNOWN.filter((m) => !now.has(m)),
      "delete it from UNTESTED_KNOWN",
    ).toEqual([]);
  });
});
