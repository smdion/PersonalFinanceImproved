/**
 * RULES.md violations sweep.
 *
 * Static-string scan of src/ for the Data-Driven Architecture violations
 * enumerated in docs/TESTING.md § "Violations to Watch For". Each rule pairs
 * with a numbered bullet in that section.
 *
 * Checked rules:
 *    1. Hardcoded category string equality (e.g., `=== '401k'`)
 *    2. Hardcoded category arrays (e.g., `['401k', '403b', 'hsa', 'ira', 'brokerage']`)
 *    3. parentCategory direct string comparison (use isPortfolioParent / isRetirementParent)
 *    4. taxType direct string comparison (use isTaxFree / config helpers)
 *    5. displayName ?? accountLabel inline fallback (use accountDisplayName())
 *    6. Direct .accountLabel read in JSX (.tsx) for display (use accountDisplayName())
 *    7. Hardcoded performance category strings in logic — bracket-index OR equality (use PERF_CATEGORY_* constants)
 *    8. useState with hardcoded account type ("401k", "ira", etc.)
 *    9. Inline `.toFixed(N) + "%"` instead of formatPercent()
 *   10. Mutation using `z.string()` for enum-typed fields (accountType, service) instead of z.enum()
 *   11. (Engine imports past the barrel: now the dependency-cruiser rule
 *       engine-through-index, `pnpm check:layers`, which sees relative imports too.)
 *   12. Hand-rolled Simple Dietz denominators outside lib/pure/investments/returns.ts
 *   13. Raw division inside formatPercent() instead of safeDivide() (H1/M1/M36/L9 class)
 *   14. Tailwind-class-returning color helper passed to inline style backgroundColor (M18 class)
 *   15. `import { z } from "zod"` instead of "zod/v4"
 *   16. taxYear/projectionYear z.number().int() field missing .min()/.max() bounds (M10 class)
 *   17. accountLabel fallback built from a template literal instead of null (M40 class)
 *   18. Hook file under src/lib/hooks/ using React hooks without a "use client" directive (H4 class)
 *   19. Local `type X = ReturnType<typeof useYState>` redeclaration instead of importing the canonical type (L37 class)
 *   20. "Monte Carlo" in user-facing .tsx text (JSX text/string literals) — use "Simulation"/"Simulations" (L126 class)
 *   21. `process.env.CRON_SECRET` read outside src/lib/auth/cron.ts (H1 class)
 *   22. API route under src/app/api/ that writes to the DB with no DEMO_ONLY guard (M5 class)
 *   23. { MFJ: <figure> Single: <figure> HOH: <figure> } object literal outside src/lib/config/ (R43 audit F4 class)
 *   24. Local const re-declaring an ALL_CAPS name already exported from constants.ts / config/ (R43 audit F1 class)
 *   25. Review-history citation in a comment — finding-ID tag (H10)/(M42)/(C2), review-findings.md, expert-review, CodeRabbit. Scans src/, tests/, and scripts/.
 *   26. Broader review-history citation in a comment — attribution phrases ("advisor-caught", "live-user finding", "code-review ... finding") and bare roadmap R## tags scan src/, tests/, and scripts/; bare ISO date-stamps scan src/ only (ambiguous elsewhere — see the pattern's own comment)
 *   27. Timezone footguns: `.toISOString().slice(0, 10)` (reads a Date's calendar day in UTC — tomorrow for a US user any evening) and `new Date("YYYY-MM-DD")` (bare date-only string parses as UTC midnight — prior day/year in US zones). Use `calendarDateOf(d)` (`src/lib/utils/calendar-date.ts`) / `parseLocalDateOnly()` (`src/lib/utils/date.ts`). Also an ESLint rule (`local/no-tz-unsafe-date-string`).
 *   28. A strategy compared with a withdrawal-strategy key (`strategy === "fixed"`). Read a property of the strategy's config.
 *
 * Intentionally NOT checked (needs semantic analysis, not string matching):
 *   - "Router computing budget expenses with different column index" (#1)
 *   - "Page showing salary not from getCurrentSalary()" (#2)
 *   - "Fallback value silently replacing missing data" (#3)
 *   - "Two routers fetching same data independently" (#4)
 *   - "What-if override leaking into non-scenario calculations" (#5)
 *   - "Metric computed via different code paths on different pages" (#6)
 *   - "Router using getLatestSnapshot() for year-level data" (#7)
 *   - "Procedure computing mortgage/cash/salary independently" (#8)
 *   - "Tax location derived from config instead of stored data" (#9)
 *   - "Local label map duplicating config" (#11) — false-positive prone
 *   - "New account type requiring code changes beyond config entry" (#13) — review-only;
 *     the synthetic-category tests at the bottom check the parts that can be checked
 *   - "Appending (Owner) suffix separately" (#15) — too many ways to write it
 *   - "Snapshot rows flat instead of grouped" (#17)
 *   - "Sub-row showing raw accountType instead of subType" (#18)
 *   - "Owner name on every sub-row" (#19)
 *   - "New financial logic in engine/projection.ts" (#20) — review-only
 *   - "Override logic inline instead of override-resolution.ts" (#22)
 *   - "Balance manipulation without balance-utils/deduction" (#23)
 *   - "Hardcoded category sort order" (#27)
 *   - "z.string() for financial amounts" (#30) — context-dependent
 *   - "Helper calling new Date() internally" (#32) — context-dependent
 *   - "UI permission check not matching router procedure type" (#33)
 *   - "API route bypassing DEMO_ONLY" (#34)
 *   - "Numeric fallback 0.04 / 0.07 / 200000" (#35) — too noisy
 *   - "Stored computed values without sync/cascade" (#36) — review-only
 *
 * This is a deliberately lighter alternative to a full eslint-plugin-ledgr
 * (deferred to v0.5.x). Trade-off: it can't reason about types, only string
 * patterns. False positives are handled via an inline allowlist below or
 * the `// lint-violation-ok: <reason>` escape hatch on the flagged line
 * (or up to 3 lines above).
 *
 * If you intentionally violate one of these patterns and have a documented
 * reason, add the file to the EXEMPT set with a comment OR add the inline
 * escape hatch comment.
 */
import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import ts from "typescript";
import {
  ACCOUNT_TYPE_CONFIG,
  DEFAULT_WITHDRAWAL_SPLITS,
  accountCategoryEnum,
  earlyAccessRuleOf,
  getAccountTypeConfig,
  getAllCategories,
  getDefaultDecumulationOrder,
  isOverflowTarget,
} from "@/lib/config/account-types";
import { calculateProjection } from "@/lib/pure/engine";
import { decumulationOverrideArraySchema } from "@/lib/pure/engine/types";
import { computeTaxBucketBreakdown } from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import { computeTaxBucketAnalysis } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import { computeTaxBucketProjection } from "@/lib/pure/accounts/tax-buckets/tax-bucket-projection";
import { earlyAccessSlices } from "@/lib/pure/accounts/early-access";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import { buildBuckets } from "@/app/(dashboard)/tax-buckets/tax-buckets-grouping";
import { categoryChartHex } from "@/lib/utils/colors";
import { accountDisplayName } from "@/lib/utils/format";
import {
  SYNTHETIC_CATEGORY,
  twoYearHousehold,
  withSyntheticCategory,
} from "../fixtures/synthetic-category";
import {
  DOLLAR_BASIS_VALUES,
  PAY_PERIOD_VALUES,
  PORTFOLIO_TAX_TYPE_VALUES,
} from "@/lib/config/enum-values";
import { BUDGET_API_SERVICE_VALUES } from "@/lib/config/budget-apps";
import { getAllStrategyKeys } from "@/lib/config/withdrawal-strategies";
import {
  RETURN_FILING_STATUS_VALUES,
  W4_FILING_STATUS_VALUES,
} from "@/lib/config/filing-status";
import { PERMISSIONS } from "@/lib/config/permissions";
import { routePercentage } from "@/lib/pure/engine/contribution-routing";
import { resolveAccumulationConfig } from "@/lib/pure/engine/override-resolution";
import { routeWithdrawalsPercentage } from "@/lib/pure/engine/withdrawal-routing/percentage";
import { computeWithdrawalEligibility } from "@/lib/pure/accounts/eligibility";
import { computeEarlyWithdrawalPenalty } from "@/lib/pure/accounts/early-withdrawal-penalty";
import { validateContributionOrder } from "@/lib/pure/contributions/contribution-order";
import {
  makeAccountBalances,
  makeAccumulationConfig,
  makeAccumulationDefaults,
  makeDecumulationConfig,
  makeEmployerMatch,
  makeYearLimits,
} from "../pure/fixtures/engine-fixtures";

// `let`, not `const`: the positive controls at the bottom point every
// scanner at a temporary tree with planted violations (withRepoRoot).
let REPO_ROOT = path.resolve(__dirname, "../..");
let SRC_DIR = path.join(REPO_ROOT, "src");
// Rules 25/26's citation checks also scan these two — a citation rots
// exactly the same way in a test comment or a script comment as it does
// in src/ (RULES.md's "comments explain the code, not its history" isn't
// scoped to shipped app code). Every other rule in this file stays
// src/-only on purpose: they check data-driven-architecture violations
// (hardcoded category strings, etc.) that legitimately look different —
// or don't apply at all — in test fixtures and one-off scripts.
let TESTS_DIR = path.join(REPO_ROOT, "tests");
let SCRIPTS_DIR = path.join(REPO_ROOT, "scripts");
// This file's own rule-definition docblocks and comments necessarily
// name the exact patterns/examples these two rules detect ("(H10)",
// "advisor review", bare "R43") — those are illustrations, not
// violations, so this file is exempt from both when scanned as a
// tests/-tree file (it still fully applies to every rule that isn't
// citation-related).
const CITATION_RULE_FILE_EXEMPT = new Set<string>([
  "tests/lint/violations.test.ts",
]);

// Files that legitimately use hardcoded categories. Each entry must include
// a reason. Adding to this list requires reviewer signoff.
const EXEMPT: Record<string, string> = {
  // The config FILE itself defines what categories exist.
  "src/lib/config/account-types.ts":
    "Defines ACCOUNT_TYPE_CONFIG and the predicate helpers",
  "src/lib/config/enum-values.ts": "Exports the enum array for Zod validators",
  // Database schema files reference column names but the field name happens
  // to match a category — not a violation, just naming.
  "src/lib/db/schema-pg.ts": "Schema column definitions, not category logic",
  "src/lib/db/schema-sqlite.ts": "Auto-generated from schema-pg.ts",
  // The seed reference file is initialization data.
  "src/lib/db/seed-defaults.ts": "Seed data initializer",
};

// The category rules match every key of ACCOUNT_TYPE_CONFIG, read at scan
// time: a category added to the config is covered with no edit here.
function categoryAlternation(): string {
  return Object.keys(ACCOUNT_TYPE_CONFIG)
    .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
}

// Canonical performance-category display strings — these should always be
// referenced via the PERF_CATEGORY_* constants from display-labels/performance.ts,
// never hardcoded as literals in logic or data-access code.
const CANONICAL_PERF_CATEGORIES = [
  "401k/IRA",
  "HSA",
  "Brokerage",
  "Retirement",
  "Portfolio",
] as const;

// ── File walker ─────────────────────────────────────────────────────

function* walkTsFiles(dir: string): Generator<string> {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".next") continue;
      yield* walkTsFiles(full);
    } else if (e.isFile() && /\.tsx?$/.test(e.name)) {
      yield full;
    }
  }
}

function relPath(abs: string): string {
  return path.relative(REPO_ROOT, abs);
}

/** The schema, split by domain under these folders (schema-pg.ts /
 *  schema-sqlite.ts are their barrels): column definitions, not logic. */
const SCHEMA_DIRS = ["src/lib/db/pg/", "src/lib/db/sqlite/"];
const inSchemaDir = (rel: string) => SCHEMA_DIRS.some((d) => rel.startsWith(d));

function isExempt(rel: string): boolean {
  return rel in EXEMPT || inSchemaDir(rel);
}

function readFileLines(filePath: string): string[] {
  return fs.readFileSync(filePath, "utf8").split("\n");
}

// ── Pattern checks ──────────────────────────────────────────────────

interface Violation {
  file: string;
  line: number;
  rule: string;
  snippet: string;
}

function findCategoryEqualityViolations(): Violation[] {
  const violations: Violation[] = [];
  const pattern = new RegExp(
    `(?:!==|===)\\s*['"](?:${categoryAlternation()})['"]`,
    "g",
  );
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      // Skip comments
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      if (
        line.includes("lint-violation-ok") ||
        (i > 0 && lines[i - 1]!.includes("lint-violation-ok")) ||
        (i > 1 && lines[i - 2]!.includes("lint-violation-ok")) ||
        (i > 2 && lines[i - 3]!.includes("lint-violation-ok"))
      ) {
        continue;
      }
      // Inline escape hatch — author asserted this is intentional.
      // Format: `... // lint-violation-ok: <reason>`
      if (pattern.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-category-string-equality",
          snippet: trimmed.slice(0, 100),
        });
      }
      pattern.lastIndex = 0; // reset for the next line
    }
  }
  return violations;
}

// Every closed set the config derives its lists from. A hand-written array
// of its members (`["401k", "403b", "ira"]`, `["MFJ", "Single", "HOH"]`)
// goes stale when the set changes: read the set, or a list the config
// derives from it. Each set is read at scan time, so a member added to
// the config is covered with no edit here.
interface ClosedSet {
  name: string;
  members: () => readonly string[];
  /** Where the set is defined (its own file may list it). */
  definedIn: string;
  /** What to use instead. */
  use: string;
}

const CLOSED_SETS: ClosedSet[] = [
  {
    name: "account category",
    members: () => Object.keys(ACCOUNT_TYPE_CONFIG),
    definedIn: "src/lib/config/account-types.ts",
    use: "getAllCategories() / categoriesWithIrsLimit() / similar (account-types.ts)",
  },
  {
    name: "filing status",
    members: () => [...RETURN_FILING_STATUS_VALUES, ...W4_FILING_STATUS_VALUES],
    definedIn: "src/lib/config/filing-status.ts",
    use: "RETURN_FILING_STATUS_VALUES / FILING_STATUS_ORDER (filing-status.ts)",
  },
  {
    name: "portfolio tax type",
    members: () => PORTFOLIO_TAX_TYPE_VALUES,
    definedIn: "src/lib/config/enum-values.ts",
    use: "PORTFOLIO_TAX_TYPE_VALUES (enum-values.ts)",
  },
  {
    name: "budget service",
    members: () => BUDGET_API_SERVICE_VALUES,
    definedIn: "src/lib/config/budget-apps.ts",
    use: "BUDGET_API_SERVICE_VALUES / BUDGET_PROVIDERS",
  },
  {
    name: "dollar basis",
    members: () => DOLLAR_BASIS_VALUES,
    definedIn: "src/lib/config/enum-values.ts",
    use: "DOLLAR_BASIS_VALUES (enum-values.ts)",
  },
  {
    name: "pay period",
    members: () => PAY_PERIOD_VALUES,
    definedIn: "src/lib/config/enum-values.ts",
    use: "PAY_PERIOD_VALUES (enum-values.ts) / PAY_PERIOD_CONFIG",
  },
  {
    name: "permission",
    members: () => PERMISSIONS,
    definedIn: "src/lib/config/permissions.ts",
    use: "PERMISSIONS (permissions.ts)",
  },
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** An array literal opening with `k` or more of the set's members, on one
 *  line or wrapped: k is 3, or every member of a smaller set. */
function closedSetArrayPattern(set: ClosedSet): RegExp {
  const members = [...new Set(set.members())];
  const alt = members.map(escapeRegExp).join("|");
  const k = Math.min(3, members.length);
  return new RegExp(
    `\\[\\s*(?:['"](?:${alt})['"]\\s*,\\s*){${k - 1},}['"](?:${alt})['"]`,
    "g",
  );
}

/** Comment lines blanked (line numbers kept), so a list in a comment or a
 *  docblock isn't a violation. */
function codeOnly(lines: string[]): string {
  return lines
    .map((l) => {
      const t = l.trim();
      return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")
        ? ""
        : l;
    })
    .join("\n");
}

/** Today's hand-written closed-set lists, per file, each with its reason.
 *  Shrink-only, like the size baseline: a new one fails, and a file whose
 *  count drops fails until its entry is lowered (or removed). */
const CLOSED_SET_LISTS_KNOWN: Record<
  string,
  { count: number; reason: string }
> = (() => {
  const reason =
    "Tax-type column order, equal to PORTFOLIO_TAX_TYPE_VALUES; using it " +
    "reflows a long render chain in a file at its size ceiling: goes when " +
    "the projection table is split";
  return {
    "src/components/retirement-projection/projection-chart.tsx": {
      count: 1,
      reason,
    },
    "src/components/retirement-projection/table/projection-table-accum-row.tsx":
      {
        count: 3,
        reason,
      },
    "src/components/retirement-projection/table/projection-table-decum-row.tsx":
      {
        count: 3,
        reason,
      },
    "src/components/retirement-projection/table/projection-table.tsx": {
      count: 4,
      reason,
    },
  };
})();

/** What fails against CLOSED_SET_LISTS_KNOWN: a file over its count (or
 *  not listed), or under it (stale entry). */
function closedSetListProblems(violations: Violation[]): string[] {
  const byFile = new Map<string, Violation[]>();
  for (const v of violations)
    byFile.set(v.file, [...(byFile.get(v.file) ?? []), v]);
  const problems: string[] = [];
  for (const [file, vs] of byFile) {
    const known = CLOSED_SET_LISTS_KNOWN[file]?.count ?? 0;
    if (vs.length > known)
      problems.push(
        `${file}: ${vs.length} lists, ${known} known\n` +
          vs.map((v) => `  :${v.line} ${v.rule}: ${v.snippet}`).join("\n"),
      );
  }
  for (const [file, { count }] of Object.entries(CLOSED_SET_LISTS_KNOWN)) {
    const now = byFile.get(file)?.length ?? 0;
    if (now < count)
      problems.push(
        `${file}: ${now} lists, ${count} known — lower its entry in CLOSED_SET_LISTS_KNOWN`,
      );
  }
  return problems;
}

function findHardcodedClosedSetArrayViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    const code = codeOnly(lines);
    // A tag's converter keeps its own copy of each set as of its tag (DESIGN
    // § Data-converting migrations: Frozen), beside the config's.
    if (rel.startsWith("src/lib/db/migrate/v")) continue;
    for (const set of CLOSED_SETS) {
      if (rel === set.definedIn) continue;
      for (const m of code.matchAll(closedSetArrayPattern(set))) {
        const i = code.slice(0, m.index).split("\n").length - 1;
        if (
          lines
            .slice(Math.max(0, i - 3), i + 1)
            .some((l) => l.includes("lint-violation-ok"))
        )
          continue;
        violations.push({
          file: rel,
          line: i + 1,
          rule: `no-hardcoded-closed-set-array (${set.name}; use ${set.use})`,
          snippet: m[0].replace(/\s+/g, " ").slice(0, 100),
        });
      }
    }
  }
  return violations;
}

function findParentCategoryStringEqualityViolations(): Violation[] {
  const violations: Violation[] = [];
  const pattern =
    /parentCategory\s*(?:===|!==)\s*["'](?:Retirement|Portfolio)["']/;
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      if (
        line.includes("lint-violation-ok") ||
        (i > 0 && lines[i - 1]!.includes("lint-violation-ok")) ||
        (i > 1 && lines[i - 2]!.includes("lint-violation-ok")) ||
        (i > 2 && lines[i - 3]!.includes("lint-violation-ok"))
      ) {
        continue;
      }
      if (pattern.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-parent-category-string-equality",
          snippet: trimmed.slice(0, 100),
        });
      }
    }
  }
  return violations;
}

function findTaxTypeStringEqualityViolations(): Violation[] {
  const violations: Violation[] = [];
  const pattern =
    /taxType\s*(?:===|!==)\s*["'](?:preTax|taxFree|hsa|afterTax|roth|traditional)["']/;
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      if (
        line.includes("lint-violation-ok") ||
        (i > 0 && lines[i - 1]!.includes("lint-violation-ok")) ||
        (i > 1 && lines[i - 2]!.includes("lint-violation-ok")) ||
        (i > 2 && lines[i - 3]!.includes("lint-violation-ok"))
      ) {
        continue;
      }
      if (pattern.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-tax-type-string-equality",
          snippet: trimmed.slice(0, 100),
        });
      }
    }
  }
  return violations;
}

// Rule 28: a strategy compared with a withdrawal-strategy key. What a
// strategy does is a property of its entry in WITHDRAWAL_STRATEGY_CONFIG.
// The keys are read at scan time, so a new strategy is covered with no edit.
function findStrategyKeyEqualityViolations(): Violation[] {
  const keys = getAllStrategyKeys().join("|");
  const pattern = new RegExp(
    `strateg\\w*\\s*(?:===|!==)\\s*["'](?:${keys})["']`,
    "i",
  );
  return findPatternViolations(pattern, "no-strategy-key-string-equality");
}

// Shared walker: runs `pattern` against every non-comment line of every
// non-exempt .ts/.tsx file under src/, honors the `// lint-violation-ok`
// escape hatch, and yields violations tagged with the given rule name.
// Optional filter restricts to a specific extension.
function findPatternViolations(
  pattern: RegExp,
  ruleName: string,
  options: {
    additionalExempt?: Set<string>;
    filterExt?: ".ts" | ".tsx";
  } = {},
): Violation[] {
  const violations: Violation[] = [];
  const { additionalExempt, filterExt } = options;
  for (const file of walkTsFiles(SRC_DIR)) {
    if (filterExt && !file.endsWith(filterExt)) continue;
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    if (additionalExempt?.has(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      if (
        line.includes("lint-violation-ok") ||
        (i > 0 && lines[i - 1]!.includes("lint-violation-ok")) ||
        (i > 1 && lines[i - 2]!.includes("lint-violation-ok")) ||
        (i > 2 && lines[i - 3]!.includes("lint-violation-ok"))
      ) {
        continue;
      }
      // Reset global regex state per line
      if (pattern.global) pattern.lastIndex = 0;
      if (pattern.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: ruleName,
          snippet: trimmed.slice(0, 100),
        });
      }
    }
  }
  return violations;
}

// Rule 5: `displayName ?? accountLabel` inline fallback — use accountDisplayName().
function findDisplayNameAccountLabelFallbackViolations(): Violation[] {
  return findPatternViolations(
    /\bdisplayName\s*\?\?\s*[A-Za-z_$][\w$]*\.accountLabel\b/,
    "no-display-name-accountlabel-fallback",
  );
}

// Rule 6: direct `.accountLabel` read in .tsx (JSX) files — use accountDisplayName().
// The helper itself (`src/lib/utils/format.ts`) legitimately reads this field,
// but format.ts is a .ts file so the .tsx filter naturally excludes it.
// `routers/performance/` router writes the column — also excluded by extension filter.
function findDirectAccountLabelReadViolations(): Violation[] {
  return findPatternViolations(
    /\.accountLabel\b/,
    "no-direct-account-label-read",
    { filterExt: ".tsx" },
  );
}

// Rule 7: hardcoded performance-category strings used in logic — bracket-index
// access OR equality/inequality comparisons. Both forms should import the
// PERF_CATEGORY_* constants from display-labels/performance.ts so a rename in one place
// propagates everywhere.
//
// Catches:
//   x["Retirement"]  /  x?.["HSA"]          — bracket-index form
//   x === "Portfolio"  /  x !== "Brokerage"  — equality form
//
// Does NOT match display strings in JSX text nodes, type unions (| "Retirement"),
// or arbitrary object labels (label: "Retirement"). Those are legitimate literal
// uses that don't participate in programmatic comparisons.
function findHardcodedPerfCategoryViolations(): Violation[] {
  const cats = CANONICAL_PERF_CATEGORIES.map((c) => c.replace("/", "\\/")).join(
    "|",
  );
  // Bracket-index: x["Retirement"] or x?.["Portfolio"]
  const bracketSrc = `\\??\\.[?]?\\[\\s*["'](?:${cats})["']\\s*\\]`;
  // Equality/inequality: === "Retirement" or !== "Brokerage"
  const equalitySrc = `(?:===|!==)\\s*["'](?:${cats})["']`;
  const combined = new RegExp(`(?:${bracketSrc}|${equalitySrc})`);
  return findPatternViolations(combined, "no-hardcoded-perf-category", {
    additionalExempt: new Set(["src/lib/config/display-labels/performance.ts"]),
  });
}

// Rule 8: `useState("401k")` or other hardcoded account-type defaults.
function findHardcodedAccountTypeStateViolations(): Violation[] {
  return findPatternViolations(
    new RegExp(
      `\\buseState\\s*(?:<[^>]*>)?\\s*\\(\\s*["'](?:${categoryAlternation()})["']`,
    ),
    "no-hardcoded-account-type-state",
  );
}

// Rule 9: inline `.toFixed(N) + "%"` or template concatenation instead of
// formatPercent(). Looks for `.toFixed(` followed shortly by `%` on the
// same line, or a backtick template with `%` after a computed expression.
function findInlinePercentFormatViolations(): Violation[] {
  // .toFixed(X) + "%"  |  .toFixed(X)}%` in a template
  const pattern =
    /\.toFixed\(\d+\)\s*(?:\+\s*["']%["']|\}\s*%\s*`|\s*,\s*["']%["'])/;
  return findPatternViolations(pattern, "no-inline-percent-format", {
    additionalExempt: new Set([
      // The format helper itself implements the conversion.
      "src/lib/utils/format.ts",
    ]),
  });
}

// Rule 10: mutation using `z.string()` for known-enum fields.
// `accountType` should be `z.enum(accountCategoryEnum())`.
// `service` should be `z.enum(["ynab","actual"])` in sync procedures
//   (or the serviceEnum from sync/_shared).
// Budget `category` and account `subType` are intentionally free-text and excluded.
// admin.ts apiConnections CRUD is exempt: it's generic CRUD over any service type,
//   not constrained to ynab/actual (tests use "simplefin", "monarch", etc.).
function findStringEnumFieldViolations(): Violation[] {
  return findPatternViolations(
    /\b(?:accountType|service)\s*:\s*z\.string\b/,
    "no-string-enum-fields",
    {
      additionalExempt: new Set(["src/server/routers/settings/admin.ts"]),
    },
  );
}

// Rule 12: hand-rolled Simple Dietz denominators outside computeReturn().
// The shape `beginBal + (... - distributions - fees) / 2` lives only in
// lib/pure/investments/returns.ts. Keyed on the name `beginBal`, not the shape.
function findHandRolledDietzDenominatorViolations(): Violation[] {
  return findPatternViolations(
    /\bbeginBal\s*\+\s*\([^)]*distributions[^)]*fees[^)]*\)\s*\/\s*2/,
    "no-hand-rolled-dietz-denominator",
    { additionalExempt: new Set(["src/lib/pure/investments/returns.ts"]) },
  );
}

// Rule 13: raw division inside formatPercent() instead of safeDivide().
// formatPercent(a / b) renders Infinity/NaN when b is 0 (the M1/M36/L9 bug
// class). Matches `formatPercent(<ident> / <ident-starting-with-a-letter>` —
// the denominator must start with a letter/underscore (not a digit), so
// `formatPercent(pct / 100)`-style percentage-point-to-fraction scale
// conversions (divisor is a literal, can never be 0) don't false-positive;
// only genuine identifier/identifier divisions (where the divisor could
// plausibly be a runtime 0) are flagged.
function findRawDivisionInFormatPercentViolations(): Violation[] {
  return findPatternViolations(
    /formatPercent\(\s*[\w.]+\s*\/\s*[a-zA-Z_][\w.]*/,
    "no-raw-division-in-format-percent",
    { additionalExempt: new Set(["src/lib/utils/format.ts"]) },
  );
}

// Rule 14: a Tailwind-class-returning color helper (accountColor,
// accountMatchColor, accountBorderColor, accountTextColor — all defined in
// colors.ts to return strings like "bg-blue-500") passed to an inline style
// backgroundColor. Silently renders no color (M18) — inline styles need a
// real hex value (categoryChartHex, CHART_COLORS, BRAND_COLORS, etc.).
function findColorHelperAsInlineStyleViolations(): Violation[] {
  return findPatternViolations(
    /backgroundColor:\s*(?:account(?:Color|MatchColor|BorderColor|TextColor))\(/,
    "no-tailwind-color-helper-as-inline-style",
  );
}

// Rule 15: `import { z } from "zod"` instead of "zod/v4". Recurred
// independently at least twice (L39, L124) — every other file in the repo
// uses the v4 import.
function findLegacyZodImportViolations(): Violation[] {
  return findPatternViolations(/from\s+["']zod["']/, "no-legacy-zod-import");
}

// Rule 16: taxYear/projectionYear z.number().int() fields with no bounds.
// The same unbounded-year bug (M10) was found independently in two
// different router files (settings/retirement.ts, projection/_shared.ts)
// months apart — the pattern recurs because there's no default. Only
// matches the exact `z.number().int()` shape with nothing chained after,
// so a field that already has `.min(...)` doesn't false-positive.
function findUnboundedYearFieldViolations(): Violation[] {
  return findPatternViolations(
    /\b(?:taxYear|projectionYear)\s*:\s*z\.number\(\)\.int\(\)\s*[,)}]/,
    "no-unbounded-year-field",
  );
}

// Rule 17: accountLabel built from a template literal containing
// accountType, passed as a fallback into accountDisplayName(). Skips its
// casing-aware Priority-3 construction and returns the raw lowercase DB key
// verbatim (M40) — pass `accountLabel: null` instead and let
// accountDisplayName() build the label itself.
function findAccountLabelTemplateFallbackViolations(): Violation[] {
  return findPatternViolations(
    /accountLabel:\s*(?:[\w.?? ]*)?`\$\{[\w.]*accountType\}/,
    "no-account-label-template-fallback",
  );
}

// Rule 18: a file under src/lib/hooks/ that calls a React hook
// (useState/useEffect/useRef/useCallback/useMemo/useContext) but doesn't
// start with a "use client" directive. Crashes at runtime if imported from
// a Server Component (H4 — found 4 instances in this exact directory).
function findMissingUseClientOnHookViolations(): Violation[] {
  const violations: Violation[] = [];
  const HOOKS_DIR = path.join(SRC_DIR, "lib/hooks");
  if (!fs.existsSync(HOOKS_DIR)) return violations;
  const reactHookPattern =
    /\buse(?:State|Effect|Ref|Callback|Memo|Context|Reducer|LayoutEffect)\(/;
  for (const file of walkTsFiles(HOOKS_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    const usesReactHook = lines.some((l) => reactHookPattern.test(l));
    if (!usesReactHook) continue;
    const firstContentLine = lines.find((l) => l.trim().length > 0) ?? "";
    if (!firstContentLine.trim().startsWith('"use client"')) {
      violations.push({
        file: rel,
        line: 1,
        rule: "no-missing-use-client-on-hook",
        snippet: firstContentLine.trim().slice(0, 100),
      });
    }
  }
  return violations;
}

// Rule 19: local `type X = ReturnType<typeof useYState>` redeclaration.
// Found independently in 7 files (L37, the maintainer's private review findings) —
// each copy is a second source of truth for the same type. If the source
// hook's return shape changes, a stale local alias can mask a type error in
// whichever file didn't get the memo, instead of surfacing it everywhere at
// once. Import the canonical type instead of re-deriving it.
function findLocalReturnTypeAliasViolations(): Violation[] {
  return findPatternViolations(
    /^\s*type\s+\w+\s*=\s*ReturnType<typeof use\w+>/,
    "no-local-return-type-alias",
  );
}

// Rule 20: "Monte Carlo" (exact phrase, case-sensitive) in .tsx files —
// user-facing text must say "Simulation"/"Simulations" instead (mandatory
// terminology rule; internal code/variable/procedure names like
// `calculateMonteCarlo()` or `mcTrials` are unaffected — those live in .ts
// files or are identifiers, not this literal two-word phrase).
//
// Restricted to .tsx (where JSX text and display strings actually live) —
// PLUS src/lib/pure/advice/report/**/*.ts (the retirement advisor report's
// narrative-generation module): that directory's whole purpose is
// generating user-facing prose as plain strings, not JSX, so it's exactly
// the kind of file this rule exists for even though it isn't a .tsx —
// found live, 2026-08-31, while scoping that feature: an enforcement hole
// this rule's original .tsx-only scoping would have otherwise left open
// in the one new place most of that feature's prose lives.
// Does NOT use findPatternViolations directly: the shared walker's comment
// filter only recognizes `//`- and `*`-prefixed lines (block-comment
// continuation style), but this codebase also has single-line JSDoc like
// `/** ...Monte Carlo... */` (projection-mc-results.tsx, projection-table.tsx,
// projection-table-mc-cell.tsx, projection-loader.tsx) which starts with "/"
// and would slip through. This walks the same way but additionally skips
// lines whose trimmed content starts with "/*" or "/**".
const MONTE_CARLO_PATTERN = /\bMonte Carlo\b/;
function isMonteCarloTerminologyScanned(rel: string): boolean {
  return rel.endsWith(".tsx") || rel.startsWith("src/lib/pure/advice/report/");
}
function findMonteCarloUserFacingTextViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (!isMonteCarloTerminologyScanned(rel)) continue;
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (
        trimmed.startsWith("//") ||
        trimmed.startsWith("*") ||
        trimmed.startsWith("/*")
      ) {
        continue;
      }
      if (
        line.includes("lint-violation-ok") ||
        (i > 0 && lines[i - 1]!.includes("lint-violation-ok")) ||
        (i > 1 && lines[i - 2]!.includes("lint-violation-ok")) ||
        (i > 2 && lines[i - 3]!.includes("lint-violation-ok"))
      ) {
        continue;
      }
      if (MONTE_CARLO_PATTERN.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-monte-carlo-user-facing-text",
          snippet: trimmed.slice(0, 100),
        });
      }
    }
  }
  return violations;
}

// Rule 21: `process.env.CRON_SECRET` read outside src/lib/auth/cron.ts.
// H1 fixed a timing-unsafe secret comparison by centralizing every
// cron-route secret check into that one file's getValidCronSecret() /
// validateCronBearerRequest() / validateCronHeaderRequest(). A new route
// reading the env var directly reopens the door to a hand-rolled (and
// possibly timing-unsafe) comparison. env.ts (startup validation, no
// comparison) and instrumentation.node.ts (sends the secret as an outgoing
// header to call our own routes, doesn't compare it) are legitimate direct
// readers and stay exempt.
function findDirectCronSecretReadViolations(): Violation[] {
  return findPatternViolations(
    /process\.env\.CRON_SECRET/,
    "no-direct-cron-secret-read",
    {
      additionalExempt: new Set([
        "src/lib/auth/cron.ts",
        "src/lib/env.ts",
        "src/instrumentation.node.ts",
      ]),
    },
  );
}

// Rule 22: an API route under src/app/api/ that writes to the DB with no
// DEMO_ONLY guard. M5 found one cron route missing the guard every sibling
// write route had; while scoping this rule, the same gap turned up
// independently in two MORE sibling routes (a start-up route since deleted,
// simplefin/daily/route.ts) that the original review never flagged — fixed
// alongside adding this rule. Detecting "does this route write" precisely
// would need semantic analysis (writes often happen via an imported helper,
// not an inline `.insert(`), so this uses an explicit allowlist of the
// routes that are read-only or enforce demo-mode elsewhere (health checks,
// the tRPC catch-all — per-procedure enforcement, not per-route; NextAuth)
// instead of a content heuristic. Every other route.ts must contain the
// string "DEMO_ONLY" somewhere.
const DEMO_GUARD_EXEMPT_ROUTES = new Set([
  "src/app/api/health/route.ts",
  "src/app/api/health/detailed/route.ts",
  "src/app/api/trpc/[trpc]/route.ts",
  "src/app/api/auth/[...nextauth]/route.ts",
]);
function findMissingDemoOnlyGuardViolations(): Violation[] {
  const violations: Violation[] = [];
  const API_DIR = path.join(SRC_DIR, "app/api");
  if (!fs.existsSync(API_DIR)) return violations;
  for (const file of walkTsFiles(API_DIR)) {
    if (!file.endsWith("route.ts")) continue;
    const rel = relPath(file);
    if (DEMO_GUARD_EXEMPT_ROUTES.has(rel)) continue;
    const content = fs.readFileSync(file, "utf8");
    if (!content.includes("DEMO_ONLY")) {
      violations.push({
        file: rel,
        line: 1,
        rule: "no-missing-demo-only-guard",
        snippet: "(no DEMO_ONLY check found anywhere in file)",
      });
    }
  }
  return violations;
}

// Rule 23 (R43): a `{ MFJ: <figure> … Single: <figure> … HOH: <figure> }`-
// shaped object literal outside src/lib/config/. Every filing-status-keyed
// tax FIGURE (a rate, threshold, or bracket table) belongs in a config
// module (see docs/RULES.md § Data-Driven Architecture and the R43 audit)
// — a re-declared one outside config/ is exactly the class of duplication
// that let `SS_TAX_THRESHOLDS` sit inline in an engine module with no
// config home (F4). Deliberately scoped to FIGURE values (the value after
// `MFJ:` must start with a digit, `[`, or `{` — a number, array, or nested
// object) so it does NOT flag `{ MFJ: "Married Filing Jointly", … }`-style
// UI display-label maps, which are a real but separate concern (TESTING.md's
// "local label map duplicating config" rule already covers those) —
// several exist in Settings editor components and are legitimate there.
// Whole-file regex (not line-by-line — a real multi-line literal spans
// several lines) matching the three keys within one balanced-ish brace
// span. Narrower than a full parser, which is fine: false negatives (a
// literal spread oddly enough to dodge the regex) are acceptable for a
// lint sweep; false positives are not, hence the curated exempt set below.
const FILING_STATUS_OBJECT_LITERAL_PATTERN =
  /\{[^{}]*\bMFJ\s*:\s*[\d[{][^{}]*\bSingle\s*:[^{}]*\bHOH\s*:[^{}]*\}/s;
const FILING_STATUS_LITERAL_EXEMPT = new Set([
  // Type/union declarations and Zod enums name the three statuses as
  // STRING VALUES ("MFJ" | "Single" | ...), not as object keys (MFJ: …) —
  // the pattern only matches the latter, but these files are exempted
  // defensively since they're the canonical definition site for the
  // enum itself, not a figure.
  "src/lib/config/enum-values.ts",
  "src/lib/pure/accounts/account-balances.types.ts",
  // Schema files reference the column's runtime type, not a literal.
  "src/lib/db/schema-pg.ts",
  "src/lib/db/schema-sqlite.ts",
]);
function findFilingStatusObjectLiteralViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (rel.startsWith("src/lib/config/")) continue;
    if (FILING_STATUS_LITERAL_EXEMPT.has(rel) || inSchemaDir(rel)) continue;
    const content = fs.readFileSync(file, "utf8");
    if (content.includes("lint-violation-ok")) continue;
    const m = FILING_STATUS_OBJECT_LITERAL_PATTERN.exec(content);
    if (m) {
      const line = content.slice(0, m.index).split("\n").length;
      violations.push({
        file: rel,
        line,
        rule: "no-filing-status-object-literal-outside-config",
        snippet: m[0].replace(/\s+/g, " ").slice(0, 100),
      });
    }
  }
  return violations;
}

// Rule 24 (R43): re-declaring an ALL_CAPS constant already exported from
// src/lib/constants.ts or src/lib/config/*.ts anywhere else in src/. Two-
// phase: collect the export names from the canonical modules, then scan
// every OTHER file for a local `const` declaration reusing one of those
// names — the exact pattern that let withdrawal-strategy-narrative.ts
// silently redeclare `NIIT_RATE = 0.038` instead of importing it from
// config/niit.ts. Deliberately scoped to ALL_CAPS constant names only, not
// PascalCase types/interfaces — a local component legitimately narrows or
// shadows a type name for its own scoped purpose far more often than it
// legitimately redeclares a shouting-case constant, so the type-name
// version of this check is left for a human pass, not a lint gate.
const CONFIG_EXPORT_DIRS = ["src/lib/constants.ts", "src/lib/config"];
const RESERVED_NAME_PATTERN = /^[A-Z][A-Z0-9_]{3,}$/;
function walkConfigFiles(): string[] {
  const files: string[] = [];
  for (const dir of CONFIG_EXPORT_DIRS) {
    const abs = path.join(REPO_ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isFile()) {
      files.push(dir);
      continue;
    }
    for (const file of walkTsFiles(abs)) files.push(relPath(file));
  }
  return files;
}
function collectConfigExportNames(): Set<string> {
  const names = new Set<string>();
  const exportRe =
    /export\s+(?:const|function|class)\s+([A-Za-z0-9_]+)|export\s+type\s+([A-Za-z0-9_]+)/g;
  for (const rel of walkConfigFiles()) {
    const abs = path.join(REPO_ROOT, rel);
    const content = fs.readFileSync(abs, "utf8");
    let m: RegExpExecArray | null;
    while ((m = exportRe.exec(content)) !== null) {
      const name = m[1] ?? m[2]!;
      if (RESERVED_NAME_PATTERN.test(name)) names.add(name);
    }
  }
  return names;
}
function findRedeclaredConfigExportViolations(): Violation[] {
  const violations: Violation[] = [];
  const reserved = collectConfigExportNames();
  // The config modules themselves are the canonical declaration site.
  const redeclarationExempt = new Set(walkConfigFiles());
  const declRe =
    /^\s*(?:export\s+)?(?:const|function|class|interface|enum)\s+([A-Za-z0-9_]+)\b/;
  const typeDeclRe = /^\s*(?:export\s+)?type\s+([A-Za-z0-9_]+)\s*=/;
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (redeclarationExempt.has(rel)) continue;
    if (isExempt(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line.includes("lint-violation-ok")) continue;
      const m = declRe.exec(line) ?? typeDeclRe.exec(line);
      if (!m) continue;
      const name = m[1]!;
      if (!reserved.has(name)) continue;
      violations.push({
        file: rel,
        line: i + 1,
        rule: "no-redeclared-config-export",
        snippet: line.trim().slice(0, 100),
      });
    }
  }
  return violations;
}

// Rule 25 (R17): review-history citations in comments — docs/RULES.md's
// "Comments explain the code, not its history" rule. Deliberately scoped to
// the highest-confidence, lowest-false-positive shapes only (same reasoning
// as R43f's narrow lint guard): a finding-ID tag in parens (H10)/(M42)/
// (L130)/(T24)/(C2), and literal references to the two dead-doc/tool names
// that were the actual recurring offenders (review-findings.md, an
// "expert-review" citation, CodeRabbit). Broader shapes — bare R## roadmap
// tags, date-stamps, PLAN-*.md filenames — are real but too free-text/
// context-dependent for a reliable regex (an R## could be a real
// identifier; a year could be a statute or tax-law year, which RULES.md
// keeps) and are left to code review, not a lint gate.
// An answer-key case id written as `<area>/<id>` (`ret/R12`,
// `household/C1`) names an answer-key case: every answer-key test title
// starts with its id, and a file's header lists its closed cases by id
// (tests/fixtures/answer-key.ts). That makes it a code reference, not
// provenance (RULES.md "Comments explain the code, not its
// history", exceptions), so both citation rules read a comment with those
// ids removed. A bare `R12` or `(C1)` is still caught.
const ANSWER_KEY_ID_REF =
  /\b(?:tax|paycheck|limits|ret|engine|strategies|sim|household)\/[A-Za-z0-9][A-Za-z0-9.:†-]*/g;
const withoutAnswerKeyIds = (comment: string) =>
  comment.replace(ANSWER_KEY_ID_REF, "");
const REVIEW_CITATION_PATTERN =
  /\((?:H|M|L|T|C)[0-9]{1,3}\)|review-findings\.md|expert-review|CodeRabbit/;
function findReviewCitationViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const root of [SRC_DIR, TESTS_DIR, SCRIPTS_DIR]) {
    for (const file of walkTsFiles(root)) {
      const rel = relPath(file);
      if (isExempt(rel) || CITATION_RULE_FILE_EXEMPT.has(rel)) continue;
      const lines = readFileLines(file);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes("lint-violation-ok")) continue;
        // Only inside a comment — a string literal or identifier that happens
        // to contain e.g. "(C2)" is not this rule's concern.
        const commentStart = Math.max(line.indexOf("//"), line.indexOf("*"));
        if (commentStart === -1) continue;
        const commentText = withoutAnswerKeyIds(line.slice(commentStart));
        const m = REVIEW_CITATION_PATTERN.exec(commentText);
        if (!m) continue;
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-review-history-citation",
          snippet: line.trim().slice(0, 100),
        });
      }
    }
  }
  return violations;
}

// Rule 26 (R17 broadened): the three shapes rule 25 deliberately left to
// code review, promoted to a lint gate after a real session reintroduced
// exactly these on top of a clean rule-25 tree — proof the "left to code
// review" half of R17 wasn't holding on its own:
//   - a bare attribution phrase ("advisor-caught", "advisor-flagged",
//     "advisor review", "live-user finding", "code-review ... finding",
//     "user request,"/"user feedback," immediately preceding what reads as
//     a citation) wrapping an otherwise-fine technical reason
//   - a bare full ISO date-stamp (YYYY-MM-DD) inside a comment — this
//     codebase's real statutory/tax-law dates are always written as a
//     year or year-RANGE (e.g. "2025-2028"), never a full calendar date,
//     so this can't collide with RULES.md's statutory-date exception
//   - a bare roadmap R## tag (R48a, R17, R6b, ...) — not a real
//     identifier anywhere else in this codebase
// A bare attribution phrase or a bare roadmap R## tag is never one of
// RULES.md's comment exceptions — safe to enforce everywhere (src/,
// tests/, scripts/).
const BROAD_CITATION_ATTRIBUTION_PATTERN = new RegExp(
  [
    "advisor[- ]caught",
    "advisor[- ]flagged",
    "advisor[- ]reviewed",
    "advisor review",
    "advisor gate",
    "live-user finding",
    "code-review[^\\n]{0,60}?finding",
    "user (?:request|feedback),",
    "\\bR[0-9]{1,3}[a-z]?\\b",
  ].join("|"),
  "i",
);
// A bare ISO date-stamp, by contrast, is genuinely ambiguous outside
// src/: test fixtures legitimately describe simulated wall-clock dates
// ("AS_OF is 2025-01-01, so projection year 0 = 2025"). A blunt regex
// can't tell that apart from an actual rotting citation — kept
// src/-only, where app code doesn't narrate test scenarios and that
// ambiguity essentially doesn't arise.
const BROAD_CITATION_DATE_PATTERN =
  /\b20[0-9]{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])\b/;
function findBroadCitationViolations(): Violation[] {
  const violations: Violation[] = [];
  const roots = [
    { dir: SRC_DIR, includeDatePattern: true },
    { dir: TESTS_DIR, includeDatePattern: false },
    { dir: SCRIPTS_DIR, includeDatePattern: false },
  ];
  for (const { dir, includeDatePattern } of roots) {
    for (const file of walkTsFiles(dir)) {
      const rel = relPath(file);
      if (isExempt(rel) || CITATION_RULE_FILE_EXEMPT.has(rel)) continue;
      const lines = readFileLines(file);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes("lint-violation-ok")) continue;
        // Only inside a comment — same scoping as rule 25.
        const commentStart = Math.max(line.indexOf("//"), line.indexOf("*"));
        if (commentStart === -1) continue;
        const commentText = withoutAnswerKeyIds(line.slice(commentStart));
        const matched =
          BROAD_CITATION_ATTRIBUTION_PATTERN.test(commentText) ||
          (includeDatePattern && BROAD_CITATION_DATE_PATTERN.test(commentText));
        if (!matched) continue;
        violations.push({
          file: rel,
          line: i + 1,
          rule: "no-broad-review-history-citation",
          snippet: line.trim().slice(0, 100),
        });
      }
    }
  }
  return violations;
}

// Rule 27: two timezone footguns (also enforced by the ESLint rule
// `local/no-tz-unsafe-date-string` — this is the belt-and-braces copy).
//   a) `d.toISOString()` renders in UTC, so `.slice(0, 10)` /
//      `.substring(0, 10)` / `.split("T")[0]` on it returns TOMORROW's date
//      for any user behind UTC once local time passes midnight there (all
//      of the US, every evening). Fix: `calendarDateOf(d)`.
//   b) `new Date("YYYY-MM-DD")` — a bare date-only string literal parses as
//      UTC midnight, which reads back as the prior day (or prior YEAR at a
//      Jan-1 boundary) in any US zone. Fix: `parseLocalDateOnly(...)` or an
//      explicit `Date.UTC(...)`.
// Both fixes live in `src/lib/utils/date.ts`. `date.ts` itself documents
// the anti-patterns; `pay-periods-in-year.ts` builds payday strings with
// `Date.UTC(...)` and reads them back the same way — internally
// UTC-consistent, reviewed.
const TZ_UNSAFE_DATE_EXEMPT = new Set<string>([
  "src/lib/utils/date.ts",
  "src/lib/pure/paycheck/pay-periods-in-year.ts",
]);
const TZ_UNSAFE_DATE_PATTERN =
  /\.toISOString\(\)\s*\.\s*(?:slice|substring)\(\s*0\s*,\s*(?:10|7)\s*\)|\.toISOString\(\)\s*\.\s*split\(\s*["']T["']\s*\)\s*\[\s*0\s*\]|new Date\(\s*["']\d{4}-\d{2}-\d{2}["']\s*\)/;
function findTzUnsafeDateViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const file of walkTsFiles(SRC_DIR)) {
    const rel = relPath(file);
    if (isExempt(rel) || TZ_UNSAFE_DATE_EXEMPT.has(rel)) continue;
    const lines = readFileLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line.includes("lint-violation-ok")) continue;
      if (!TZ_UNSAFE_DATE_PATTERN.test(line)) continue;
      violations.push({
        file: rel,
        line: i + 1,
        rule: "no-tz-unsafe-date-extraction",
        snippet: line.trim().slice(0, 100),
      });
    }
  }
  return violations;
}

// ── Tests ───────────────────────────────────────────────────────────

function formatViolations(label: string, violations: Violation[]): string {
  if (violations.length === 0) return "";
  return (
    `\n${label} (${violations.length}):\n` +
    violations.map((v) => `  ${v.file}:${v.line}\n    ${v.snippet}`).join("\n")
  );
}

describe("RULES.md violations sweep", () => {
  it("no hardcoded category string equality (=== '401k', etc.)", () => {
    const violations = findCategoryEqualityViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} category-string-equality violations. ` +
          `Use the predicates in src/lib/config/account-types.ts (isInLimit401kGroup, ` +
          `tracksCostBasis, etc.) instead of comparing strings directly.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no hand-written list of a closed set (['401k', '403b', ...], ['MFJ', 'Single', 'HOH'], ...)", () => {
    const problems = closedSetListProblems(
      findHardcodedClosedSetArrayViolations(),
    );
    if (problems.length > 0) {
      expect.fail(
        `Hand-written closed-set lists. Read the set from src/lib/config/ ` +
          `(each rule names what to use); a list fixed lowers its count in ` +
          `CLOSED_SET_LISTS_KNOWN.\n` +
          problems.join("\n"),
      );
    }
  });

  it("no parentCategory direct string equality (use isPortfolioParent / isRetirementParent)", () => {
    const violations = findParentCategoryStringEqualityViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} parentCategory-string-equality violations. ` +
          `Use isPortfolioParent() / isRetirementParent() from account-types.ts.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no taxType direct string equality (use isTaxFree / config predicates)", () => {
    const violations = findTaxTypeStringEqualityViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} taxType-string-equality violations. ` +
          `Use isTaxFree() and config predicates from account-types.ts.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no withdrawal-strategy key equality (read the strategy's config)", () => {
    const violations = findStrategyKeyEqualityViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} strategy-key-equality violations. ` +
          `Read a property of the strategy's entry in WITHDRAWAL_STRATEGY_CONFIG.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no `displayName ?? accountLabel` inline fallback (use accountDisplayName())", () => {
    const violations = findDisplayNameAccountLabelFallbackViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} display-name-fallback violations. ` +
          `Use accountDisplayName() from @/lib/utils/format instead of the ` +
          `inline \`displayName ?? accountLabel\` pattern — the helper handles ` +
          `the full priority chain and owner suffix logic.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no direct .accountLabel reads in .tsx files (use accountDisplayName())", () => {
    const violations = findDirectAccountLabelReadViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} direct-accountLabel-read violations. ` +
          `Display code should call accountDisplayName(account, ownerName) ` +
          `instead of reading .accountLabel directly — the helper handles ` +
          `displayName override priority and owner naming rules.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no hardcoded perf-category strings in logic — bracket-index or equality (use PERF_CATEGORY_* constants)", () => {
    const violations = findHardcodedPerfCategoryViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} hardcoded-perf-category violations. ` +
          `Import PERF_CATEGORY_DEFAULT / PERF_CATEGORY_HSA / PERF_CATEGORY_BROKERAGE ` +
          `/ PERF_CATEGORY_RETIREMENT / PERF_CATEGORY_PORTFOLIO from ` +
          `@/lib/config/display-labels instead of comparing or indexing ` +
          `with literal strings.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no useState() with hardcoded account type default", () => {
    const violations = findHardcodedAccountTypeStateViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} hardcoded-account-type-state violations. ` +
          `Use getAllCategories()[0]! or another config-derived default for ` +
          `form state initialization.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no inline `.toFixed(N) + '%'` (use formatPercent())", () => {
    const violations = findInlinePercentFormatViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} inline-percent-format violations. ` +
          `Use formatPercent() from @/lib/utils/format for percent display ` +
          `so all call sites render consistently.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no z.string() for known-enum fields (accountType, service) — use z.enum()", () => {
    const violations = findStringEnumFieldViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} string-enum-field violations. ` +
          `Use z.enum(accountCategoryEnum()) for accountType, ` +
          `z.enum(["ynab","actual"]) for service. ` +
          `Budget category and account subType are free-text and exempt.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no hand-rolled Simple Dietz denominators (use computeReturn()/sumAccounts() from src/lib/pure/investments/returns.ts)", () => {
    const violations = findHandRolledDietzDenominatorViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} hand-rolled-dietz-denominator violations. ` +
          `Use computeReturn()/sumAccounts() from src/lib/pure/investments/returns.ts ` +
          `instead of reimplementing the return formula.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no raw division inside formatPercent() (use safeDivide())", () => {
    const violations = findRawDivisionInFormatPercentViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} raw-division-in-formatPercent violations. ` +
          `Wrap the division in safeDivide() from src/lib/utils/math.ts — an ` +
          `unguarded divisor of 0 renders Infinity/NaN.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no Tailwind-class-returning color helper passed to inline style backgroundColor", () => {
    const violations = findColorHelperAsInlineStyleViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} color-helper-as-inline-style violations. ` +
          `accountColor()/accountMatchColor()/accountBorderColor()/accountTextColor() ` +
          `return Tailwind class strings, not hex — use categoryChartHex() or a ` +
          `CHART_COLORS/BRAND_COLORS hex value for inline styles instead.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it('no `import { z } from "zod"` (use "zod/v4")', () => {
    const violations = findLegacyZodImportViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} legacy-zod-import violations. ` +
          `Import from "zod/v4" like every other file in the repo.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no unbounded taxYear/projectionYear z.number().int() fields", () => {
    const violations = findUnboundedYearFieldViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} unbounded-year-field violations. ` +
          `Add .min(1900).max(2100) (or similar) — this exact gap was found ` +
          `independently in two different router files.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no accountLabel fallback built from a template literal (use null)", () => {
    const violations = findAccountLabelTemplateFallbackViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} accountLabel-template-fallback violations. ` +
          `Pass accountLabel: null instead — accountDisplayName() falls through ` +
          `to its own casing-aware construction; a hand-built fallback string can ` +
          `get returned verbatim (raw lowercase DB key) instead.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it('no hook in src/lib/hooks/ using React hooks without a "use client" directive', () => {
    const violations = findMissingUseClientOnHookViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} missing-use-client-on-hook violations. ` +
          `Add "use client"; as the first line — importing a hook that calls ` +
          `React hooks from a Server Component crashes at runtime.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no local `type X = ReturnType<typeof useYState>` redeclaration", () => {
    const violations = findLocalReturnTypeAliasViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} local-return-type-alias violations. ` +
          `Import the canonical type instead of re-deriving it locally — a ` +
          `stale local alias can mask a type error when the source hook's ` +
          `return shape changes.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it('no "Monte Carlo" in user-facing .tsx text (use "Simulation"/"Simulations")', () => {
    const violations = findMonteCarloUserFacingTextViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} Monte-Carlo-user-facing-text violations. ` +
          `User-facing text (JSX text, tooltips, labels, titles) must say ` +
          `"Simulation"/"Simulations" instead of "Monte Carlo" — internal code ` +
          `(variable names, function names like calculateMonteCarlo(), tRPC ` +
          `procedure names, .ts-only comments) may keep "monteCarlo"/"mc" naming.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no direct process.env.CRON_SECRET read outside src/lib/auth/cron.ts", () => {
    const violations = findDirectCronSecretReadViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} direct-cron-secret-read violations. ` +
          `Use getValidCronSecret()/validateCronBearerRequest()/` +
          `validateCronHeaderRequest() from src/lib/auth/cron.ts instead of ` +
          `reading and comparing the secret directly — a hand-rolled ` +
          `comparison can reintroduce a timing oracle (H1).\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no API route under src/app/api/ missing a DEMO_ONLY guard", () => {
    const violations = findMissingDemoOnlyGuardViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} missing-demo-only-guard violations. ` +
          `Add a DEMO_ONLY check (return 403 "Forbidden: demo mode is ` +
          `read-only" when process.env.DEMO_ONLY === "true") before any DB ` +
          `write, matching every sibling write route. If this route is ` +
          `genuinely read-only or enforces demo-mode elsewhere, add it to ` +
          `DEMO_GUARD_EXEMPT_ROUTES in this file instead.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no { MFJ: … Single: … HOH: … } object literal outside src/lib/config/ (R43)", () => {
    const violations = findFilingStatusObjectLiteralViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} filing-status-object-literal violations. ` +
          `Every filing-status-keyed tax figure belongs in a config module ` +
          `(src/lib/config/) — move this table there and import it, rather ` +
          `than re-declaring it. If this really is the canonical definition ` +
          `site for the MFJ/Single/HOH enum itself (not a figure), add it to ` +
          `FILING_STATUS_LITERAL_EXEMPT in this file instead.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no re-declared name already exported from constants.ts / config/ (R43)", () => {
    const violations = findRedeclaredConfigExportViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} redeclared-config-export violations. ` +
          `This name is already exported from src/lib/constants.ts or a ` +
          `src/lib/config/ module — import it instead of re-declaring a ` +
          `local copy that can silently drift from the original.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("an answer-key <area>/<id> in a comment is a code reference; a bare tag is not", () => {
    const read = (c: string) => withoutAnswerKeyIds(c);
    expect(REVIEW_CITATION_PATTERN.test(read("// the household/C1 loan"))).toBe(
      false,
    );
    expect(
      BROAD_CITATION_ATTRIBUTION_PATTERN.test(
        read("// closed: ret/R12, ret/R16"),
      ),
    ).toBe(false);
    expect(REVIEW_CITATION_PATTERN.test(read("// the C1 loan (C1)"))).toBe(
      true,
    );
    expect(
      BROAD_CITATION_ATTRIBUTION_PATTERN.test(read("// closed: R12")),
    ).toBe(true);
    // A path isn't an id: `lib/pure` is left alone, and `review/R12` too.
    expect(
      BROAD_CITATION_ATTRIBUTION_PATTERN.test(read("// see review/R12")),
    ).toBe(true);
  });

  it("no review-history citation in comments (finding-ID tags, review-findings.md, expert-review, CodeRabbit)", () => {
    const violations = findReviewCitationViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} review-history-citation violations. ` +
          `Comments explain the code to a cold reader, not which review ` +
          `session/finding produced the line (docs/RULES.md "Comments ` +
          `explain the code, not its history"). Keep the technical reasoning, ` +
          `drop the citation — it belongs in the commit message.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no broad review-history citation in comments (attribution phrases, bare dates, R## tags)", () => {
    const violations = findBroadCitationViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} broad review-history-citation violations. ` +
          `Same rule as "no review-history citation" above, widened to the ` +
          `shapes that rule's regex can't safely catch (docs/RULES.md ` +
          `"Comments explain the code, not its history"): "advisor-caught"/` +
          `"live-user finding"/"code-review ... finding" attribution phrases, ` +
          `bare ISO date-stamps, and bare roadmap R## tags. Keep the ` +
          `technical reasoning, drop the citation — it belongs in the commit ` +
          `message. If this is a genuine RULES.md-exempt case (a statutory ` +
          `date range), ` +
          `add \`lint-violation-ok\` to that line rather than reintroducing ` +
          `the citation shape elsewhere.\n` +
          formatViolations("Violations", violations),
      );
    }
  });

  it("no timezone-unsafe date handling (.toISOString().slice / new Date('YYYY-MM-DD'))", () => {
    const violations = findTzUnsafeDateViolations();
    if (violations.length > 0) {
      expect.fail(
        `Found ${violations.length} timezone-unsafe date sites. Either ` +
          `\`d.toISOString().slice(0, 10)\` (reads the calendar day in UTC — ` +
          `tomorrow for any user behind UTC every evening) or ` +
          `\`new Date("YYYY-MM-DD")\` (a bare date-only string parses as UTC ` +
          `midnight — the prior day, or prior year at a Jan-1 boundary, in ` +
          `any US zone). Use \`calendarDateOf(d)\` / \`parseLocalDateOnly(s)\` ` +
          `from \`src/lib/utils/date.ts\`. If UTC is genuinely intended (an ` +
          `internally UTC-consistent key never compared to a local day), add ` +
          `\`lint-violation-ok\` to that line.\n` +
          formatViolations("Violations", violations),
      );
    }
  });
});

// ── Positive controls ───────────────────────────────────────────────
// A scanner whose pattern silently stopped matching would still report
// "no violations" above. Each control plants one violation in a throwaway
// tree laid out like the repo and requires the rule to flag that file.

function withRepoRoot<T>(root: string, fn: () => T): T {
  const saved = { REPO_ROOT, SRC_DIR, TESTS_DIR, SCRIPTS_DIR };
  REPO_ROOT = root;
  SRC_DIR = path.join(root, "src");
  TESTS_DIR = path.join(root, "tests");
  SCRIPTS_DIR = path.join(root, "scripts");
  try {
    return fn();
  } finally {
    ({ REPO_ROOT, SRC_DIR, TESTS_DIR, SCRIPTS_DIR } = saved);
  }
}

function scanPlanted(
  finder: () => Violation[],
  files: Record<string, string>,
): string[] {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lint-control-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(root, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
    }
    return withRepoRoot(root, () => finder().map((v) => v.file));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const POSITIVE_CONTROLS: [string, () => Violation[], Record<string, string>][] =
  [
    [
      "category equality",
      findCategoryEqualityViolations,
      { "src/a.ts": 'if (t === "401k") run();\n' },
    ],
    [
      "closed-set array",
      findHardcodedClosedSetArrayViolations,
      { "src/a.ts": 'const c = ["401k", "403b", "ira"];\n' },
    ],
    [
      "parentCategory equality",
      findParentCategoryStringEqualityViolations,
      { "src/a.ts": 'if (a.parentCategory === "Retirement") run();\n' },
    ],
    [
      "taxType equality",
      findTaxTypeStringEqualityViolations,
      { "src/a.ts": 'if (b.taxType === "roth") run();\n' },
    ],
    [
      "strategy key equality",
      findStrategyKeyEqualityViolations,
      { "src/a.ts": 'if (activeStrategy !== "fixed") run();\n' },
    ],
    [
      "displayName ?? accountLabel",
      findDisplayNameAccountLabelFallbackViolations,
      { "src/a.ts": "const n = a.displayName ?? a.accountLabel;\n" },
    ],
    [
      ".accountLabel in .tsx",
      findDirectAccountLabelReadViolations,
      { "src/a.tsx": "const n = a.accountLabel;\n" },
    ],
    [
      "perf category literal",
      findHardcodedPerfCategoryViolations,
      { "src/a.ts": 'const v = totals?.["HSA"];\n' },
    ],
    [
      "useState account type",
      findHardcodedAccountTypeStateViolations,
      { "src/a.tsx": 'const [t] = useState("401k");\n' },
    ],
    [
      "inline percent",
      findInlinePercentFormatViolations,
      { "src/a.ts": 'const s = r.toFixed(1) + "%";\n' },
    ],
    [
      "z.string() enum field",
      findStringEnumFieldViolations,
      { "src/a.ts": "const s = z.object({ accountType: z.string() });\n" },
    ],
    [
      "hand-rolled Dietz",
      findHandRolledDietzDenominatorViolations,
      {
        "src/a.ts":
          "const d = beginBal + (contributions - distributions - fees) / 2;\n",
      },
    ],
    [
      "raw division in formatPercent",
      findRawDivisionInFormatPercentViolations,
      { "src/a.ts": "const s = formatPercent(gain / basis);\n" },
    ],
    [
      "color helper as inline style",
      findColorHelperAsInlineStyleViolations,
      { "src/a.tsx": "const st = { backgroundColor: accountColor(t) };\n" },
    ],
    [
      'import from "zod"',
      findLegacyZodImportViolations,
      { "src/a.ts": 'import { z } from "zod";\n' },
    ],
    [
      "unbounded year field",
      findUnboundedYearFieldViolations,
      { "src/a.ts": "const s = z.object({ taxYear: z.number().int() });\n" },
    ],
    [
      "accountLabel template fallback",
      findAccountLabelTemplateFallbackViolations,
      { "src/a.ts": "const o = { accountLabel: `${a.accountType}` };\n" },
    ],
    [
      'hook without "use client"',
      findMissingUseClientOnHookViolations,
      {
        "src/lib/hooks/use-thing.ts":
          'import { useState } from "react";\nexport const useThing = () => useState(0);\n',
      },
    ],
    [
      "local ReturnType alias",
      findLocalReturnTypeAliasViolations,
      { "src/a.ts": "type S = ReturnType<typeof useThing>;\n" },
    ],
    [
      '"Monte Carlo" in UI text',
      findMonteCarloUserFacingTextViolations,
      { "src/a.tsx": "export const L = () => <p>Monte Carlo odds</p>;\n" },
    ],
    [
      "direct CRON_SECRET read",
      findDirectCronSecretReadViolations,
      { "src/a.ts": "const s = process.env.CRON_SECRET;\n" },
    ],
    [
      "API route without DEMO_ONLY",
      findMissingDemoOnlyGuardViolations,
      { "src/app/api/thing/route.ts": "export async function POST() {}\n" },
    ],
    [
      "filing-status literal outside config",
      findFilingStatusObjectLiteralViolations,
      { "src/a.ts": "const T = { MFJ: 1, Single: 2, HOH: 3 };\n" },
    ],
    [
      "redeclared config export",
      findRedeclaredConfigExportViolations,
      {
        "src/lib/config/limits.ts": "export const FIXTURE_LIMIT = 1;\n",
        "src/a.ts": "const FIXTURE_LIMIT = 2;\n",
      },
    ],
    [
      "review citation",
      findReviewCitationViolations,
      { "src/a.ts": "// guards the empty case (H10)\nexport {};\n" },
    ],
    [
      "broad citation",
      findBroadCitationViolations,
      { "src/a.ts": "// advisor-caught: guards the empty case\nexport {};\n" },
    ],
    [
      "timezone-unsafe date",
      findTzUnsafeDateViolations,
      { "src/a.ts": "const d = new Date().toISOString().slice(0, 10);\n" },
    ],
  ];

describe("RULES.md violations sweep — positive controls", () => {
  it.each(POSITIVE_CONTROLS)(
    "%s: flags a planted violation",
    (_, finder, files) => {
      const planted = Object.keys(files).filter(
        (f) => !f.startsWith("src/lib/config/"),
      );
      expect(scanPlanted(finder, files)).toEqual(planted);
    },
  );

  it.each(CLOSED_SETS.map((set) => [set.name, set] as const))(
    "closed-set array: flags a wrapped hand list of %s, not its own file",
    (_, set) => {
      const members = [...new Set(set.members())].slice(0, 3);
      const list = `export const L = [\n${members.map((m) => `  "${m}",`).join("\n")}\n];\n`;
      expect(
        scanPlanted(findHardcodedClosedSetArrayViolations, {
          "src/a.ts": list,
          [set.definedIn]: list,
        }),
      ).toEqual(["src/a.ts"]);
    },
  );

  it("honors the lint-violation-ok escape hatch", () => {
    expect(
      scanPlanted(findCategoryEqualityViolations, {
        "src/a.ts": 'if (t === "401k") run(); // lint-violation-ok: fixture\n',
      }),
    ).toEqual([]);
  });

  it("covers every finder in this file", () => {
    const src = fs.readFileSync(__filename, "utf8");
    const finders = [...src.matchAll(/^function (find\w+Violations)\(/gm)].map(
      (m) => m[1],
    );
    const controlled = new Set(POSITIVE_CONTROLS.map(([, f]) => f.name));
    expect(
      finders.filter(
        (f) => f !== "findPatternViolations" && !controlled.has(f!),
      ),
    ).toEqual([]);
  });
});

describe("config facts the engine relies on", () => {
  // A goal's draw is capped by the overflow targets' parts and priced at
  // their basis ratio, which counts basis-tracked parts only.
  it("every overflow target category is basis-tracked", () => {
    const targets = getAllCategories().filter(isOverflowTarget);
    expect(targets.length).toBeGreaterThan(0);
    for (const category of targets)
      expect(getAccountTypeConfig(category).balanceStructure).toBe(
        "basis_tracking",
      );
  });
});

// ── One config entry adds an account type ──────────────────────────
//
// RULES.md § Account Types promises that adding an account type is one
// ACCOUNT_TYPE_CONFIG entry. These tests add a synthetic category to the
// config object for the length of one test. The entry is added at run
// time, so a list derived when its module loads would miss it too: a fix
// derives at call time (or this test re-evaluates the modules).

describe("one config entry adds an account type", () => {
  it("the category rules here cover a category added to the config", () => {
    withSyntheticCategory(() => {
      expect(
        scanPlanted(findCategoryEqualityViolations, {
          "src/a.ts": `if (t === "${SYNTHETIC_CATEGORY}") run();\n`,
        }),
      ).toEqual(["src/a.ts"]);
    });
    expect(Object.keys(ACCOUNT_TYPE_CONFIG)).not.toContain(SYNTHETIC_CATEGORY);
  });

  it("the account-category enum includes it", () => {
    withSyntheticCategory(() => {
      expect(accountCategoryEnum()).toContain(SYNTHETIC_CATEGORY);
    });
  });

  it("the default withdrawal order includes it", () => {
    withSyntheticCategory(() => {
      expect(getDefaultDecumulationOrder()).toContain(SYNTHETIC_CATEGORY);
    });
  });

  // The engine reads the category list at call time, so an entry added at
  // run time reaches each router.
  it("percentage contribution routing reaches it", () => {
    withSyntheticCategory(() => {
      const config = makeAccumulationConfig({ routingMode: "percentage" });
      Reflect.set(config.accountSplits, SYNTHETIC_CATEGORY, 1);
      const limits = makeYearLimits();
      Reflect.set(limits, SYNTHETIC_CATEGORY, Infinity);
      const match = makeEmployerMatch();
      Reflect.set(match, SYNTHETIC_CATEGORY, 0);
      const { slots } = routePercentage(1000, config, limits, match);
      expect(slots.map((s) => s.category)).toContain(SYNTHETIC_CATEGORY);
    });
  });

  it("an override's account caps reach it", () => {
    withSyntheticCategory(() => {
      const accountCaps = {};
      Reflect.set(accountCaps, SYNTHETIC_CATEGORY, 500);
      const config = resolveAccumulationConfig(
        2030,
        makeAccumulationDefaults(),
        [{ year: 2030, accountCaps }],
      );
      expect(Reflect.get(config.accountCaps, SYNTHETIC_CATEGORY)).toBe(500);
    });
  });

  it("early access and its penalty follow the entry's fields, not its name", () => {
    withSyntheticCategory(() => {
      // An HSA-like entry: locked for non-medical use before 65, at 20%.
      Reflect.set(ACCOUNT_TYPE_CONFIG, SYNTHETIC_CATEGORY, {
        ...ACCOUNT_TYPE_CONFIG.hsa,
      });
      const account = {
        name: "Synthetic",
        category: "hsa" as const,
        taxType: "hsa",
        ownerBirth: { year: 1980, month: 1 },
      };
      Reflect.set(account, "category", SYNTHETIC_CATEGORY);
      const exposure = computeWithdrawalEligibility({
        year: 2030,
        indAccounts: [account],
        indBalance: new Map([["k", 1000]]),
        indKey: () => "k",
        indBasis: new Map(),
      });
      expect(exposure.byKey.get("k")?.penaltyFreeAmount).toBe(0);
      const { penaltyCost } = computeEarlyWithdrawalPenalty({
        exposure,
        withdrawnByKey: new Map([["k", 100]]),
      });
      expect(penaltyCost).toBe(20);
    });
  });

  it("the contribution order flags a triple tax-advantaged entry by its field, not its name", () => {
    withSyntheticCategory(() => {
      Reflect.set(ACCOUNT_TYPE_CONFIG, SYNTHETIC_CATEGORY, {
        ...ACCOUNT_TYPE_CONFIG.hsa,
        displayLabel: "Synthetic Plan",
      });
      const [warning] = validateContributionOrder(["401k", SYNTHETIC_CATEGORY]);
      expect(warning).toMatchObject({
        category: SYNTHETIC_CATEGORY,
        position: 1,
      });
      expect(warning?.message).toContain("Synthetic Plan appears after");
    });
  });

  it("two triple tax-advantaged types don't flag each other", () => {
    withSyntheticCategory(() => {
      Reflect.set(ACCOUNT_TYPE_CONFIG, SYNTHETIC_CATEGORY, {
        ...ACCOUNT_TYPE_CONFIG.hsa,
        displayLabel: "Synthetic Plan",
      });
      const infos = (order: string[]) =>
        validateContributionOrder(order).filter((w) => w.severity === "info");
      expect(infos([SYNTHETIC_CATEGORY, "hsa"])).toEqual([]);
      expect(infos(["hsa", SYNTHETIC_CATEGORY])).toEqual([]);
      // Config order: hsa, then the synthetic entry added at the end.
      expect(
        infos(["401k", SYNTHETIC_CATEGORY, "hsa"]).map((w) => [
          w.category,
          w.position,
        ]),
      ).toEqual([
        ["hsa", 2],
        [SYNTHETIC_CATEGORY, 1],
      ]);
    });
  });

  it("percentage withdrawal routing draws from it", () => {
    withSyntheticCategory(() => {
      const config = makeDecumulationConfig({
        withdrawalRoutingMode: "percentage",
      });
      Reflect.set(config.withdrawalSplits, SYNTHETIC_CATEGORY, 1);
      const balances = makeAccountBalances();
      Reflect.set(balances, SYNTHETIC_CATEGORY, {
        structure: "basis_tracking",
        balance: 10000,
        basis: 10000,
      });
      const { slots } = routeWithdrawalsPercentage(1000, config, balances);
      const slot = slots.find((s) => String(s.category) === SYNTHETIC_CATEGORY);
      expect(slot?.withdrawal).toBeGreaterThan(0);
    });
  });

  it("the default withdrawal order and the Retirement page's order editor include it", () => {
    withSyntheticCategory(() => {
      expect(getDefaultDecumulationOrder()).toContain(SYNTHETIC_CATEGORY);
      expect(getAllCategories()).toContain(SYNTHETIC_CATEGORY);
    });
  });

  it.fails(
    "the default withdrawal splits include it (v0.11 One config entry: DEFAULT_WITHDRAWAL_SPLITS is built at load)",
    () => {
      withSyntheticCategory(() => {
        expect(DEFAULT_WITHDRAWAL_SPLITS).toHaveProperty([SYNTHETIC_CATEGORY]);
      });
    },
  );

  it("an account's name shows its label", () => {
    withSyntheticCategory(() => {
      expect(
        accountDisplayName(
          { accountType: SYNTHETIC_CATEGORY, institution: "Bank" },
          "Pat",
        ),
      ).toContain("Synthetic Plan");
    });
  });

  it.fails(
    "charts draw it in its own colour (v0.11 One config entry: CATEGORY_CHART_HEX is built at load)",
    () => {
      withSyntheticCategory(() => {
        expect(categoryChartHex(SYNTHETIC_CATEGORY, false)).toBe("#123456");
      });
    },
  );

  it.fails(
    "the projection inputs accept it (v0.11 One config entry: router schemas are built at load)",
    () => {
      withSyntheticCategory(() => {
        const parsed = decumulationOverrideArraySchema.safeParse([
          { year: 2030, withdrawalOrder: [SYNTHETIC_CATEGORY] },
        ]);
        expect(parsed.success).toBe(true);
      });
    },
  );

  it("a two-year projection contributes to it, then draws from it", () => {
    withSyntheticCategory(() => {
      const input = twoYearHousehold();
      const [working, retired] = calculateProjection(input).projectionByYear;
      if (
        working?.phase !== "accumulation" ||
        retired?.phase !== "decumulation"
      )
        throw new Error("expected a working year, then a retired one");
      expect(
        working.slots.find((s) => String(s.category) === SYNTHETIC_CATEGORY)
          ?.employeeContrib,
      ).toBeGreaterThan(0);
      expect(
        retired.slots.find((s) => String(s.category) === SYNTHETIC_CATEGORY)
          ?.withdrawal,
      ).toBeGreaterThan(0);
    });
  });

  it("Tax Buckets count its balance in its tax bucket", () => {
    withSyntheticCategory(() => {
      const breakdown = computeTaxBucketBreakdown(
        {
          accounts: [
            {
              portfolioAccountId: 1,
              institution: "Bank",
              taxType: "afterTax",
              accountType: "brokerage" as const,
              subType: null,
              label: null,
              parentCategory: "Retirement",
              amount: 1000,
              ownerPersonId: 1,
              performanceAccountId: null,
              displayName: null,
              accountLabel: null,
            },
          ].map((a) => {
            Reflect.set(a, "accountType", SYNTHETIC_CATEGORY);
            return a;
          }),
        },
        [{ id: 1, name: "Pat" }],
        [],
      );
      expect(breakdown.portfolioByTaxType.afterTax).toBe(1000);
      expect(
        Reflect.get(breakdown.portfolioByAccount, SYNTHETIC_CATEGORY),
      ).toMatchObject({
        balance: 1000,
      });
    });
  });

  /** Tax Buckets' "now" entry ($1,000, owner 50 in 2030) and "At
   *  Retirement" entry ($2,000 in 2031) of one synthetic-category account. */
  function syntheticTaxBucketEntries(like: "hsa" | "ira" | "401k") {
    const taxType = like === "hsa" ? ("hsa" as const) : ("preTax" as const);
    const row = {
      portfolioAccountId: 1,
      institution: "Bank",
      taxType,
      accountType: like,
      subType: null,
      label: null,
      parentCategory: "Retirement",
      amount: 1000,
      ownerPersonId: 1,
      performanceAccountId: 1,
      displayName: null,
      accountLabel: null,
    };
    Reflect.set(row, "accountType", SYNTHETIC_CATEGORY);
    const people = [{ id: 1, name: "Pat", birthYear: 1980 }];
    const [now] = computeTaxBucketAnalysis({
      breakdown: computeTaxBucketBreakdown({ accounts: [row] }, people, []),
      performanceAccounts: [
        {
          id: 1,
          accountType: like,
          ownerPersonId: 1,
          isActive: true,
          separationDate: null,
          accountLabel: "Synthetic",
          displayName: null,
          institution: "Bank",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2030-06-01T12:00:00Z"),
    });
    // At retirement: the engine's per-account row, a year on.
    const balance = {
      accountKey: accountIdKeyOf({
        performanceAccountId: 1,
        category: SYNTHETIC_CATEGORY as never,
        taxType,
        ownerPersonId: 1,
      }),
      name: "Synthetic",
      category: SYNTHETIC_CATEGORY as never,
      taxType,
      ownerPersonId: 1,
      balance: 2000,
      contribution: 0,
    };
    const { entries } = computeTaxBucketProjection({
      nowEntries: [now!],
      projectionByYear: [2030, 2031].map(
        (year) =>
          ({
            phase: "accumulation",
            year,
            individualAccountBalances: [balance],
          }) as never,
      ),
      people,
    });
    return { now: now!, atRetirement: entries[0]! };
  }

  /** The synthetic category given `like`'s config entry, plus `fields`. */
  function setSyntheticEntry(like: "hsa" | "ira" | "401k", fields = {}) {
    Reflect.set(ACCOUNT_TYPE_CONFIG, SYNTHETIC_CATEGORY, {
      ...ACCOUNT_TYPE_CONFIG[like],
      ...fields,
    });
  }

  it("Tax Buckets' early access follows the entry's earlyAccessRule, as the engine's does", () => {
    for (const like of ["hsa", "ira", "401k"] as const) {
      withSyntheticCategory(() => {
        setSyntheticEntry(like);
        const engineSlices = (balance: number, currentAge: number) =>
          earlyAccessSlices(earlyAccessRuleOf(like), {
            balance,
            currentAge,
            age59HalfMet: false,
            currentYear: 2030,
            isRoth: false,
            ruleOf55Met: false,
            contributionBasis: 0,
            conversionLayers: [],
          });
        const { now, atRetirement } = syntheticTaxBucketEntries(like);
        expect(now.slices, like).toEqual(engineSlices(1000, 50));
        expect(atRetirement.slices, like).toEqual(engineSlices(2000, 51));
      });
    }
  });

  it("Tax Buckets counts a type with no early-access rule as accessible, as the engine does", () => {
    withSyntheticCategory(() => {
      // A 457(b)-like entry: a 401k's fields, no early-access gate.
      setSyntheticEntry("401k", { earlyAccessRule: "none" });
      const { now, atRetirement } = syntheticTaxBucketEntries("401k");
      for (const [view, entry] of [
        ["now", now],
        ["at retirement", atRetirement],
      ] as const) {
        const { householdAccessible, householdLocked } = buildBuckets([entry]);
        expect(householdAccessible, view).toBe(entry.balance);
        expect(householdLocked, view).toBe(0);
      }
    });
  });

  // The scan below parses all of src/ (seconds, more under coverage). It
  // runs here, once, so no case pays for it: an `it.fails` case that timed
  // out on the parse would pass.
  beforeAll(() => {
    moduleLoadLists();
  }, 60_000);

  it("no other category list or schema is built when its module loads", () => {
    expect(moduleLoadLists()).toEqual([...BUILT_AT_LOAD].sort());
  });

  for (const site of BUILT_AT_LOAD)
    it.fails(
      `${site} reads the config when used (v0.11 One config entry: lists and schemas built at load)`,
      () => {
        expect(moduleLoadLists()).not.toContain(site);
      },
    );
});

/** Category lists and schemas still built when their module loads, so a
 *  category added later misses them. */
const BUILT_AT_LOAD = [
  "src/app/(dashboard)/historical/historical-content.tsx ALL_portfolioBreakdownCols",
  "src/components/retirement-projection/table/projection-table-decum-row.model.ts CATEGORY_ORDER",
  "src/components/retirement-projection/projection-display.ts catDisplayLabel",
  "src/components/retirement-projection/table/bucket-slots.ts bucketSlotMap",
  "src/components/retirement-projection/table/bucket-slots.ts _singleBucketCategories",
  "src/lib/config/account-types.ts DEFAULT_WITHDRAWAL_SPLITS",
  "src/lib/pure/engine/types/overrides.schema.ts lumpSumSchema",
  "src/lib/pure/engine/types/overrides.schema.ts decumulationDefaultsInputSchema",
  "src/lib/pure/engine/types/overrides.schema.ts decumulationOverrideArraySchema",
  "src/lib/pure/engine/types/overrides.schema.ts storedWithdrawalOrderSchema",
  "src/lib/pure/engine/types/overrides.schema.ts storedWithdrawalSplitsSchema",
  "src/lib/utils/colors.ts ACCOUNT_TYPE_COLORS",
  "src/lib/utils/colors.ts CATEGORY_CHART_HEX",
  "src/lib/pure/household/what-if.schema.ts zSandboxContribAdditions",
  "src/server/routers/net-worth/portfolio-snapshot-input.ts portfolioSnapshotInput",
  "src/server/routers/net-worth/snapshot-accounts.ts snapshotAccountInput",
  "src/server/routers/performance/accounts.ts performanceAccountInput",
  "src/server/services/projection/projection-run.ts accumulationOverrideArraySchema",
  "src/server/routers/projection/tax-optimization.ts withdrawalStrategyChoiceSchema",
  "src/server/routers/contribution/accounts.ts contributionAccountInput",
];

const CATEGORY_LIST_CALLS = new Set([
  "getAllCategories",
  "getEngineCategories",
  "categoriesWithTaxPreference",
  "categoriesWithoutTaxPreference",
  "categoriesWithIrsLimit",
  "getDefaultDecumulationOrder",
  "getDefaultAccumulationOrder",
  "accountCategoryEnum",
  "tradPreferenceEngineCategories",
]);

/** Every top-level `const` under src/ whose value calls a category-list
 *  function or iterates ACCOUNT_TYPE_CONFIG outside a function body, as
 *  "<file> <name>". The scan parses all of src/, so it runs once per file
 *  and every case reads the same result (src/ doesn't change mid-run). */
let moduleLoadListsFound: readonly string[] | undefined;
function moduleLoadLists(): string[] {
  moduleLoadListsFound ??= scanModuleLoadLists();
  return [...moduleLoadListsFound];
}

function scanModuleLoadLists(): string[] {
  const root = path.resolve(__dirname, "../..");
  const readsAtLoad = (node: ts.Node): boolean => {
    if (ts.isFunctionLike(node)) return false;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && CATEGORY_LIST_CALLS.has(callee.text))
        return true;
      const arg = node.arguments[0];
      if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "Object" &&
        arg &&
        ts.isIdentifier(arg) &&
        arg.text === "ACCOUNT_TYPE_CONFIG"
      )
        return true;
    }
    return (
      ts.forEachChild(node, (child) => readsAtLoad(child) || undefined) ?? false
    );
  };
  const found: string[] = [];
  for (const file of walkTsFiles(path.join(root, "src"))) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const decl of statement.declarationList.declarations)
        if (decl.initializer && readsAtLoad(decl.initializer))
          found.push(
            `${path.relative(root, file).split(path.sep).join("/")} ${decl.name.getText(source)}`,
          );
    }
  }
  return found.sort();
}

// ── UI structure known lists (owner Q4, v0.10.4) ────────────────────
//
// Shrink-only, recorded at today's count before the UI work: a new entry
// fails, and an entry that goes fails until it is removed here.

/** Client `page.tsx` files under app/(dashboard): each becomes a thin
 *  server page and a `<route>-content.tsx`. */
const CLIENT_PAGES_KNOWN: string[] = [];

/** Hook files in a `hooks/` folder outside lib/hooks: a hook lives in one
 *  of three homes (its route, its feature folder, lib/hooks). */
const HOOK_FOLDERS_KNOWN: string[] = [];

/** Skeleton returns on missing data, per file: a failed query shows the
 *  skeleton forever. Each goes to QueryBoundary. */
const SKELETON_RETURNS_KNOWN: Record<string, { count: number }> = {};

/** Client page.tsx files under app/(dashboard). */
function clientPages(root: string): string[] {
  return [...walkTsFiles(path.join(root, "src/app/(dashboard)"))]
    .filter((f) => path.basename(f) === "page.tsx")
    .filter((f) => /^\s*["']use client["']/.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(root, f))
    .sort();
}

/** Files in a `hooks/` folder anywhere under src/ but lib/hooks. */
function hookFolderFiles(root: string): string[] {
  return [...walkTsFiles(path.join(root, "src"))]
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .filter((f) => f.includes("/hooks/") && !f.startsWith("src/lib/hooks/"))
    .sort();
}

/**
 * `if (<missing>) return <…Skeleton…>;` per file: the test reads a loading
 * flag (`isLoading`, `isPending`) or a negation (`!data`), alone or in an
 * `||`, and the one statement returns JSX holding a `*Skeleton*` element.
 * A return through QueryBoundary is the fix, not a site.
 */
function skeletonReturns(file: string, text: string): number {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const missing = (e: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(e)) return missing(e.expression);
    if (
      ts.isBinaryExpression(e) &&
      e.operatorToken.kind === ts.SyntaxKind.BarBarToken
    )
      return missing(e.left) || missing(e.right);
    if (
      ts.isPrefixUnaryExpression(e) &&
      e.operator === ts.SyntaxKind.ExclamationToken
    )
      return true;
    return /(^|\.)(isLoading|isPending)$/.test(e.getText(sf));
  };
  const boundary = (e: ts.Expression): boolean => {
    const inner = ts.isParenthesizedExpression(e) ? e.expression : e;
    const open = ts.isJsxElement(inner) ? inner.openingElement : inner;
    return (
      (ts.isJsxOpeningElement(open) || ts.isJsxSelfClosingElement(open)) &&
      open.tagName.getText(sf) === "QueryBoundary"
    );
  };
  const skeleton = (n: ts.Node): boolean =>
    ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) &&
      /Skeleton/.test(n.tagName.getText(sf))) ||
    ts.forEachChild(n, skeleton) === true;
  let count = 0;
  const visit = (n: ts.Node) => {
    if (ts.isIfStatement(n) && missing(n.expression)) {
      const then = n.thenStatement;
      const only = ts.isBlock(then) ? then.statements : [then];
      const [ret] = only;
      if (
        only.length === 1 &&
        ret &&
        ts.isReturnStatement(ret) &&
        ret.expression &&
        !boundary(ret.expression) &&
        skeleton(ret.expression)
      )
        count += 1;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return count;
}

function skeletonReturnsIn(root: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const abs of walkTsFiles(path.join(root, "src"))) {
    if (!abs.endsWith(".tsx")) continue;
    const n = skeletonReturns(abs, fs.readFileSync(abs, "utf8"));
    if (n > 0) out[path.relative(root, abs).split(path.sep).join("/")] = n;
  }
  return out;
}

/** What fails against a known list: a new entry, or one that went. */
function knownListProblems(
  name: string,
  now: Record<string, number>,
  known: Record<string, number>,
): string[] {
  const problems: string[] = [];
  for (const [file, n] of Object.entries(now))
    if (n > (known[file] ?? 0))
      problems.push(`${file}: ${n}, ${known[file] ?? 0} known in ${name}`);
  for (const [file, n] of Object.entries(known))
    if ((now[file] ?? 0) < n)
      problems.push(
        `${file}: ${now[file] ?? 0}, ${n} known — lower or remove its entry in ${name}`,
      );
  return problems;
}

const ones = (files: string[]) => Object.fromEntries(files.map((f) => [f, 1]));
const counts = (list: Record<string, { count: number }>) =>
  Object.fromEntries(Object.entries(list).map(([f, { count }]) => [f, count]));

describe("UI structure known lists (owner Q4, v0.10.4)", () => {
  it("client page.tsx files under app/(dashboard) only shrink", () => {
    expect(
      knownListProblems(
        "CLIENT_PAGES_KNOWN",
        ones(clientPages(REPO_ROOT)),
        ones(CLIENT_PAGES_KNOWN),
      ),
    ).toEqual([]);
  });

  it("hook files in a hooks/ folder outside lib/hooks only shrink", () => {
    expect(
      knownListProblems(
        "HOOK_FOLDERS_KNOWN",
        ones(hookFolderFiles(REPO_ROOT)),
        ones(HOOK_FOLDERS_KNOWN),
      ),
    ).toEqual([]);
  });

  it("skeleton returns on missing data only shrink", () => {
    expect(
      knownListProblems(
        "SKELETON_RETURNS_KNOWN",
        skeletonReturnsIn(REPO_ROOT),
        counts(SKELETON_RETURNS_KNOWN),
      ),
    ).toEqual([]);
  });

  it("the finders see what they look for, and not their neighbours", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledgr-ui-known-"));
    try {
      const put = (file: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), text);
      };
      put(
        "src/app/(dashboard)/a/page.tsx",
        '"use client";\nexport default 1;\n',
      );
      put("src/app/(dashboard)/b/page.tsx", "export default 1;\n");
      put("src/components/x/hooks/use-x.ts", "export const x = 1;\n");
      put("src/lib/hooks/use-y.ts", "export const y = 1;\n");
      put(
        "src/components/x/view.tsx",
        [
          "export function A({ q }) {",
          "  if (q.isLoading || !q.data) return <CardSkeleton />;",
          "  if (!q.data) {",
          "    return (<div><Skeleton /></div>);",
          "  }",
          "  if (q.error) return <Skeleton />;",
          "  if (q.isLoading) return <QueryBoundary query={q} fallback={<Skeleton />} />;",
          "  if (!q.data) return (<QueryBoundary query={q} fallback={<Skeleton />} />);",
          "  if (!q.data) return null;",
          "  return <p />;",
          "}",
        ].join("\n"),
      );
      expect(clientPages(root)).toEqual(["src/app/(dashboard)/a/page.tsx"]);
      expect(hookFolderFiles(root)).toEqual([
        "src/components/x/hooks/use-x.ts",
      ]);
      expect(skeletonReturnsIn(root)).toEqual({
        "src/components/x/view.tsx": 2,
      });
      expect(knownListProblems("L", { a: 2, c: 1 }, { a: 1, b: 1 })).toEqual([
        "a: 2, 1 known in L",
        "c: 1, 0 known in L",
        "b: 0, 1 known — lower or remove its entry in L",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
