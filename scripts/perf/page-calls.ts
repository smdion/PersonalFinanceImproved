/**
 * Per-page call timer: replays each page's on-load queries (page-manifest.ts) through the app
 * router's caller, the way a page load runs them: the layout's shell prefetch, the page.tsx
 * prefetch, then the page's other queries as one batch. For each page and rep a new process runs a cold pass (empty caches), then
 * a warm pass, and reports per call the server ms, SQL statements and engine runs, plus the
 * event-loop delay during each pass. Prints medians per page and call, and one `@@PERF-JSON` line.
 *
 *   tsx scripts/perf/page-calls.ts [--pages /,/networth] [--reps 5] [--seed e2e-d] [--network]
 *       [--verbose] [--out <file>] [--now <iso>]
 *
 * `--now` stops every process's clock at that instant (fixed-clock.ts), so counts don't move with
 * the day or with a slow step's cache expiry.
 * The database is the app's own (DATABASE_URL, else SQLITE_PATH), and only a `ledgr_realdata_*`
 * or `ledgr_test*` one (database-guard.ts): some reads write. `--seed <household>` first builds
 * that database from empty with the migrator and seeds a tests/baseline household through the
 * write procedures. Network calls fail at once unless `--network`. Output holds timings, counts,
 * procedure paths and error codes only: never a figure, a name or an error message.
 */
import { spawnSync } from "node:child_process";
import Module, { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { TRPCError } from "@trpc/server";
import { assertTimerDatabase } from "./database-guard";
import { fixClock } from "./fixed-clock";
import { PAGES, SHELL, type ManifestCall, type PageIds } from "./page-manifest";
import type { WorkCounts } from "@/lib/perf/work-scope";

interface CallTiming extends WorkCounts {
  path: string;
  ms: number;
  /** The tRPC error code when the call threw; "SKIPPED" when it had no input. */
  error?: string;
}

interface PassTiming {
  shellMs: number;
  prefetchMs: number;
  pageMs: number;
  lagP99Ms: number;
  lagMaxMs: number;
  calls: CallTiming[];
}

const ROOT = path.resolve(__dirname, "../..");

/** `server-only` throws outside Next's server build, and the timer runs server code directly. */
function stubServerOnly() {
  const localRequire = createRequire(__filename);
  const id = localRequire.resolve("server-only");
  const stub = new Module(id);
  stub.loaded = true;
  localRequire.cache[id] = stub;
}
stubServerOnly();
const MARK = "@@PAGE ";
const FAILED = "@@FAILED ";
const VERBOSE = process.argv.includes("--verbose");

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
}

const ADMIN = {
  user: {
    id: "perf",
    name: "Page timer",
    email: "perf@local",
    role: "admin" as const,
    permissions: [],
  },
  expires: "2099-12-31T23:59:59.999Z",
};

/** Opens the app router's caller on the app's database: a new read memo per request. */
async function openCaller() {
  const [{ db }, { appRouter }, trpc, scope] = await Promise.all([
    import("@/lib/db"),
    import("@/server/routers"),
    import("@/server/trpc"),
    import("@/server/data/request-scope"),
  ]);
  const factory = trpc.createCallerFactory(appRouter);
  return () =>
    factory(
      trpc.internalCtx({
        db,
        session: ADMIN,
        demoSchema: null,
        reads: scope.createReadMemo(),
      }),
    );
}

type Caller =
  Awaited<ReturnType<typeof openCaller>> extends () => infer C ? C : never;

function procedure(caller: Caller, dotted: string) {
  let target: unknown = caller;
  for (const segment of dotted.split("."))
    target = (target as Record<string, unknown>)[segment];
  return target as (input?: unknown) => Promise<unknown>;
}

async function timeCalls(
  caller: Caller,
  calls: ManifestCall[],
  ids: PageIds,
  results: Map<string, unknown>,
): Promise<CallTiming[]> {
  const { measureWork } = await import("@/lib/perf/work-scope");
  return Promise.all(
    calls.map(async (c): Promise<CallTiming> => {
      const input = c.input?.(ids);
      if (input === null)
        return { ...zeroCounts(), path: c.path, ms: 0, error: "SKIPPED" };
      const run = procedure(caller, c.path);
      let error: string | undefined;
      const { counts, ms } = await measureWork(async () => {
        try {
          results.set(c.path, await (c.input ? run(input) : run()));
        } catch (cause) {
          error = cause instanceof TRPCError ? cause.code : "THREW";
        }
      });
      return { path: c.path, ms, ...counts, ...(error ? { error } : {}) };
    }),
  );
}

/** The shell's calls take no input. */
const NO_IDS: PageIds = {
  budgetProfile: null,
  contributionProfile: null,
  salaryProfile: null,
  year: 0,
  today: "",
};

function zeroCounts(): WorkCounts {
  return { sqlStatements: 0, engineRuns: 0, poolQueueMs: 0, poolRunMs: 0 };
}

/** The active profiles as the client resolves them, from the shell's results. */
async function idsFrom(results: Map<string, unknown>): Promise<PageIds> {
  const { storedRowId } = await import("@/lib/utils/stored-integer");
  const keys = await import("@/lib/constants/settings-keys");
  const settings = (results.get("settings.appSettings.list") ?? []) as {
    key: string;
    value: unknown;
  }[];
  const listed = (pathName: string) =>
    (results.get(pathName) ?? []) as { id: number; isActive?: boolean }[];
  const activeOf = (key: string, pathName: string) => {
    const id = storedRowId(settings.find((s) => s.key === key)?.value, null);
    return listed(pathName).some((p) => p.id === id) ? id : null;
  };
  const now = new Date();
  return {
    budgetProfile:
      listed("budget.listProfileChoices").find((p) => p.isActive)?.id ?? null,
    contributionProfile: activeOf(
      keys.SK_ACTIVE_CONTRIB_PROFILE_ID,
      "contributionProfile.list",
    ),
    salaryProfile: activeOf(
      keys.SK_ACTIVE_SALARY_PROFILE_ID,
      "salaryProfile.list",
    ),
    year: now.getFullYear(),
    today: now.toISOString().slice(0, 10),
  };
}

async function runPass(open: () => Caller, route: string): Promise<PassTiming> {
  const page = PAGES.find((p) => p.route === route);
  if (!page) throw new Error(`page-calls: no page ${route} in the manifest`);
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  const results = new Map<string, unknown>();
  const shellStart = performance.now();
  const shell = await timeCalls(open(), SHELL, NO_IDS, results);
  const shellMs = Math.round(performance.now() - shellStart);
  const ids = await idsFrom(results);
  // The page.tsx prefetch is its own request; the client's calls it fills don't run again.
  const prefetch = page.prefetch ?? [];
  const prefetchStart = performance.now();
  const prefetched = await timeCalls(open(), prefetch, ids, results);
  const prefetchMs = Math.round(performance.now() - prefetchStart);
  const served = new Set(prefetch.map((p) => p.path));
  const pageStart = performance.now();
  const calls = await timeCalls(
    open(),
    page.calls.filter((c) => !served.has(c.path)),
    ids,
    results,
  );
  const pageMs = Math.round(performance.now() - pageStart);
  lag.disable();
  return {
    shellMs,
    prefetchMs,
    pageMs,
    lagP99Ms: Math.round(lag.percentile(99) / 1e6),
    lagMaxMs: Math.round(lag.max / 1e6),
    calls: [
      ...shell.map((c) => ({ ...c, path: `shell:${c.path}` })),
      ...prefetched.map((c) => ({ ...c, path: `prefetch:${c.path}` })),
      ...calls,
    ],
  };
}

/** The app's own log lines can quote stored text, so a child prints only its result line. */
function silenceAppLogs() {
  console.log = () => undefined;
  console.error = () => undefined;
  console.warn = () => undefined;
}

/**
 * A failure as a child may print it without --verbose: the error's class, its tRPC code and the
 * code locations it passed through, never its message (which can quote stored text).
 */
function safeFailure(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const code = error instanceof TRPCError ? ` ${error.code}` : "";
  // A module name, never data: the one part of a message that is printed.
  const missing = /^Cannot find module '([^']+)'/.exec(error.message)?.[1];
  const unresolved = missing ? ` (cannot find module ${missing})` : "";
  // The stack starts with "Name: message"; a stack that doesn't gives no frames.
  const stack = error.stack ?? "";
  const head = String(error);
  const frames = (stack.startsWith(head) ? stack.slice(head.length) : "")
    .split("\n")
    .filter((line) => /^\s+at \S.*:\d+:\d+\)?$/.test(line))
    .slice(0, 6)
    .map((line) => line.trim().replace(/^at /, ""));
  return `${error.name}${code}${unresolved} at ${frames.join(" < ")}`;
}

/** Runs a child's work; a failure prints its safe line, which the parent shows. */
async function childStep(work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    if (VERBOSE)
      process.stderr.write(
        `${error instanceof Error ? error.stack : String(error)}\n`,
      );
    process.stdout.write(`${FAILED}${safeFailure(error)}\n`);
    process.exit(1);
  }
  process.exit(0);
}

/** One process: the cold pass, then the warm pass, printed as one line. */
async function child(route: string) {
  if (!process.argv.includes("--verbose")) silenceAppLogs();
  const open = await openCaller();
  // The stored Simulation and projection results outlive a process; cold starts without them.
  const [{ db }, schema] = await Promise.all([
    import("@/lib/db"),
    import("@/lib/db/schema"),
  ]);
  await db.delete(schema.projectionCache);
  const cold = await runPass(open, route);
  const warm = await runPass(open, route);
  process.stdout.write(`${MARK}${JSON.stringify({ route, cold, warm })}\n`);
}

async function seedChild(key: string) {
  const { HOUSEHOLDS } = await import("../../tests/baseline/households");
  const { seedHousehold } = await import("../../tests/baseline/seed");
  const household = HOUSEHOLDS.find((h) => h.key === key);
  if (!household) throw new Error(`page-calls: no household ${key}`);
  const open = await openCaller();
  await seedHousehold(open(), household);
}

function spawnSelf(args: string[]) {
  const now = arg("now");
  const result = spawnSync(
    process.execPath,
    [...process.execArgv, __filename, ...args, ...(now ? ["--now", now] : [])],
    { cwd: ROOT, env: process.env, encoding: "utf8", maxBuffer: 64 << 20 },
  );
  if (result.status !== 0) {
    const failure = result.stdout
      .split("\n")
      .find((line) => line.startsWith(FAILED));
    throw new Error(
      [
        `page-calls: ${args.join(" ")} exited ${result.status ?? result.signal}`,
        failure ?? "(it printed no failure line)",
        VERBOSE
          ? result.stderr.slice(-4000)
          : "(--verbose shows its output; never on a realdata copy)",
      ].join("\n"),
    );
  }
  return result.stdout;
}

/** Files a new checkout lacks, which `pnpm dev` and `pnpm build` make first: made here the same way. */
const GENERATED = [
  { file: "src/lib/generated/engine-hash.ts", script: "engine-hash" },
  { file: "monte-carlo-worker.js", script: "build:mc-worker" },
];

function buildGenerated() {
  for (const { file, script } of GENERATED) {
    if (fs.existsSync(path.join(ROOT, file))) continue;
    progress(`building ${file} (pnpm ${script})`);
    const built = spawnSync("pnpm", ["-s", script], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (built.status !== 0)
      throw new Error(`page-calls: pnpm ${script} exited ${built.status}`);
  }
}

const onPostgres = () => /^postgres/.test(process.env.DATABASE_URL ?? "");

/** One statement on the PostgreSQL server's maintenance database. */
async function serverQuery(sql: string) {
  const { default: pg } = await import("pg");
  const admin = new URL(process.env.DATABASE_URL!);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** `name` passed the guard, so it is a timer database. */
const dropDatabase = (name: string) =>
  serverQuery(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);

/** A new empty database for `--seed`: PostgreSQL's dropped and created, SQLite's file removed. */
async function freshDatabase(name: string) {
  if (onPostgres()) {
    await dropDatabase(name);
    await serverQuery(`CREATE DATABASE "${name}"`);
  } else {
    const file = process.env.SQLITE_PATH!;
    for (const suffix of ["", "-wal", "-shm"])
      fs.rmSync(`${file}${suffix}`, { force: true });
  }
  const migrated = spawnSync(
    path.join(ROOT, "node_modules/.bin/tsx"),
    ["db-migrate.ts"],
    { cwd: ROOT, env: process.env, encoding: "utf8" },
  );
  if (migrated.status !== 0)
    throw new Error(`page-calls: migrator exited ${migrated.status}`);
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[mid]!
    : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};

type Run = { route: string; cold: PassTiming; warm: PassTiming };

function summarize(runs: Run[], pass: "cold" | "warm") {
  const passes = runs.map((r) => r[pass]);
  const byCall = new Map<string, CallTiming[]>();
  for (const p of passes)
    p.calls.forEach((c, i) => {
      const key = `${i}:${c.path}`;
      byCall.set(key, [...(byCall.get(key) ?? []), c]);
    });
  const calls = [...byCall.values()].map((list) => ({
    path: list[0]!.path,
    ms: median(list.map((c) => c.ms)),
    sqlStatements: median(list.map((c) => c.sqlStatements)),
    engineRuns: median(list.map((c) => c.engineRuns)),
    poolRunMs: median(list.map((c) => c.poolRunMs)),
    errors: [...new Set(list.flatMap((c) => (c.error ? [c.error] : [])))],
  }));
  const pageCalls = calls.filter((c) => !c.path.startsWith("shell:"));
  const sum = (list: typeof calls, field: "sqlStatements" | "engineRuns") =>
    list.reduce((total, c) => total + c[field], 0);
  return {
    totalMs: median(passes.map((p) => p.shellMs + p.prefetchMs + p.pageMs)),
    shellMs: median(passes.map((p) => p.shellMs)),
    prefetchMs: median(passes.map((p) => p.prefetchMs)),
    pageMs: median(passes.map((p) => p.pageMs)),
    shellSqlStatements: sum(
      calls.filter((c) => c.path.startsWith("shell:")),
      "sqlStatements",
    ),
    lagP99Ms: median(passes.map((p) => p.lagP99Ms)),
    lagMaxMs: median(passes.map((p) => p.lagMaxMs)),
    sqlStatements: sum(pageCalls, "sqlStatements"),
    engineRuns: sum(pageCalls, "engineRuns"),
    calls: calls.sort((a, b) => b.ms - a.ms),
  };
}

async function main() {
  const name = assertTimerDatabase(process.env);
  const now = arg("now");
  if (now) fixClock(now);
  process.env.NEXTAUTH_SECRET ??= "page-timer-placeholder-secret-32-chars!!";
  if (!process.argv.includes("--network"))
    globalThis.fetch = () =>
      Promise.reject(new Error("network disabled in the page timer"));

  const childRoute = arg("child");
  if (childRoute) return childStep(() => child(childRoute));
  const seedKey = arg("seed-child");
  if (seedKey) return childStep(() => seedChild(seedKey));

  buildGenerated();
  const household = arg("seed");
  if (household) {
    // The migrator reads .env for any variable not set, so it could reach another database.
    if (fs.existsSync(path.join(ROOT, ".env")))
      throw new Error(
        "page-calls: --seed refuses a checkout with a .env file; run it from one without",
      );
    progress(`seeding ${household} into ${name}`);
    await freshDatabase(name);
    spawnSelf(["--seed-child", household, ...(VERBOSE ? ["--verbose"] : [])]);
  }
  const reps = Number(arg("reps") ?? 5);
  const routes = arg("pages")?.split(",") ?? PAGES.map((p) => p.route);
  const passOn = ["--network", "--verbose"].filter((flag) =>
    process.argv.includes(flag),
  );
  const report: Record<string, unknown> = {};
  for (const route of routes) {
    const runs: Run[] = [];
    for (let rep = 0; rep < reps; rep++) {
      progress(`${route} rep ${rep + 1} of ${reps}`);
      const out = spawnSelf(["--child", route, ...passOn]);
      const line = out.split("\n").find((l) => l.startsWith(MARK));
      if (!line) throw new Error(`page-calls: ${route} printed no result`);
      runs.push(JSON.parse(line.slice(MARK.length)) as Run);
    }
    const cold = summarize(runs, "cold");
    const warm = summarize(runs, "warm");
    report[route] = { reps, cold, warm };
    const top = cold.calls
      .slice(0, 3)
      .map((c) => `${c.path} ${c.ms}`)
      .join(", ");
    console.log(
      `${route}: cold ${cold.totalMs} ms (shell ${cold.shellMs}, prefetch ${cold.prefetchMs}, page ${cold.pageMs}), warm ${warm.totalMs} ms; sql shell ${cold.shellSqlStatements}, page ${cold.sqlStatements}/${warm.sqlStatements}, engine ${cold.engineRuns}/${warm.engineRuns}; lag p99 ${cold.lagP99Ms} ms; top: ${top}`,
    );
  }
  if (household && onPostgres()) await dropDatabase(name);
  const json = JSON.stringify({ database: name, report });
  const out = arg("out");
  if (out) fs.writeFileSync(out, `${json}\n`);
  console.log(`@@PERF-JSON ${json}`);
  finished = true;
}

/** Steps, by page and rep, on stderr: so a run that stops shows where. */
const progress = (step: string) =>
  process.stderr.write(`page-calls: ${step}\n`);

let finished = false;
// A step that never settles empties the event loop, and Node would exit 0 with nothing printed.
process.on("beforeExit", () => {
  if (finished || arg("child") || arg("seed-child")) return;
  console.error("page-calls: stopped before finishing: a step never settled");
  process.exitCode = 1;
});

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
