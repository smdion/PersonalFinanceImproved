/**
 * Page work ratchet (CI blocks on it). The page timer (scripts/perf/page-calls.ts) loads every
 * manifest page once, cold then warm, on a SQLite test database seeded with the e2e-d household,
 * its clock stopped at the baseline suite's instant. scripts/ratchets/page-work.json records each
 * page's SQL statements and engine runs per pass, and the shell's. They are exact, so one more
 * fails: a lost cache, a new N+1 or a new engine run. A fall is recorded with `--update` in the
 * same commit, which never raises; check-ratchets holds the file against the base.
 *
 *   pnpm check:page-work [--update]
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { PAGE_WORK_FILE, type Counts } from "./ratchets/counts";

const HOUSEHOLD = "e2e-d";
/** tests/baseline/router-suite.ts's BASELINE_NOW. */
const FIXED_NOW = "2026-03-07T18:00:00.000Z";

type CallSummary = { path: string; sqlStatements: number; engineRuns: number };
type PassSummary = {
  sqlStatements: number;
  engineRuns: number;
  calls: CallSummary[];
};
type Report = {
  report: Record<string, { cold: PassSummary; warm: PassSummary }>;
};

/** The timer's report as flat counts: `<page> <pass> sql|engine`, and the shell's once. */
export function countsOf({ report }: Report): Counts {
  const counts: Counts = {};
  const routes = Object.keys(report);
  for (const pass of ["cold", "warm"] as const) {
    const shell = (report[routes[0]!]?.[pass].calls ?? []).filter((c) =>
      c.path.startsWith("shell:"),
    );
    counts[`shell ${pass} sql`] = shell.reduce(
      (n, c) => n + c.sqlStatements,
      0,
    );
    counts[`shell ${pass} engine`] = shell.reduce(
      (n, c) => n + c.engineRuns,
      0,
    );
    for (const route of routes) {
      counts[`${route} ${pass} sql`] = report[route]![pass].sqlStatements;
      counts[`${route} ${pass} engine`] = report[route]![pass].engineRuns;
    }
  }
  return counts;
}

type Verdict = { ok: boolean; update?: Counts; messages: string[] };

/** A rise fails; a fall, a new page or a gone one fails until `--update` records it. */
export function judge(recorded: Counts, measured: Counts): Verdict {
  const keys = [
    ...new Set([...Object.keys(recorded), ...Object.keys(measured)]),
  ];
  const rose = keys.filter(
    (k) => (measured[k] ?? 0) > (recorded[k] ?? Infinity),
  );
  const moved = keys.filter((k) => measured[k] !== recorded[k]);
  const line = (k: string) =>
    `${k}: ${measured[k] ?? "gone"}, ${recorded[k] ?? "new"} recorded`;
  if (rose.length > 0)
    return {
      ok: false,
      messages: [
        `Page work rose:\n  ${rose.map(line).join("\n  ")}`,
        "Find the lost cache, the new query per row or the new engine run. A rise the owner",
        `accepts is recorded by hand with a Ratchet-raise: ${PAGE_WORK_FILE} — <key> +N, <reason> trailer.`,
      ],
    };
  if (moved.length > 0)
    return {
      ok: false,
      update: measured,
      messages: [
        `Page work fell or its pages changed:\n  ${moved.map(line).join("\n  ")}`,
        `Run pnpm check:page-work --update and commit ${PAGE_WORK_FILE}.`,
      ],
    };
  return {
    ok: true,
    messages: [`Page work: ${keys.length} counts as recorded.`],
  };
}

/** Seeds a new SQLite test database and runs the timer once per page. */
function measure(): Counts {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "page-work-"));
  try {
    const out = path.join(dir, "report.json");
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      SQLITE_PATH: path.join(dir, "ledgr_test_page_work.db"),
    };
    delete env.DATABASE_URL;
    const run = spawnSync(
      path.join("node_modules", ".bin", "tsx"),
      [
        "scripts/perf/page-calls.ts",
        "--seed",
        HOUSEHOLD,
        "--reps",
        "1",
        "--now",
        FIXED_NOW,
        "--out",
        out,
      ],
      { env, stdio: ["ignore", "ignore", "inherit"] },
    );
    if (run.status !== 0)
      throw new Error(`check:page-work: the page timer exited ${run.status}`);
    return countsOf(JSON.parse(fs.readFileSync(out, "utf8")) as Report);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main(argv: string[]): number {
  const recorded = fs.existsSync(PAGE_WORK_FILE)
    ? (JSON.parse(fs.readFileSync(PAGE_WORK_FILE, "utf8")) as Counts)
    : {};
  const verdict = judge(recorded, measure());
  if (argv.includes("--update") && verdict.update) {
    fs.writeFileSync(
      PAGE_WORK_FILE,
      `${JSON.stringify(verdict.update, null, 2)}\n`,
    );
    console.log(`${PAGE_WORK_FILE} updated.`);
    return 0;
  }
  for (const m of verdict.messages)
    (verdict.ok ? console.log : console.error)(m);
  return verdict.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
