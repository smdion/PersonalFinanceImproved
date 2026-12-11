/**
 * Engine CPU gates over tests/benchmarks/engine-cpu.test.ts's three households, 200 seeded trials
 * each on one thread, timed in CPU ms.
 *
 *   pnpm check:engine-cpu [--base <rev> | --base-dir <checkout>]
 *       Paired: the base (default: the merge base on origin/main) and HEAD run at once, ROUNDS
 *       rounds, launch order alternating. Fails when the rounds' median slowdown is over
 *       PAIRED_LIMIT, or over the largest `Perf-raise: <item> +N%, <reason>` trailer in
 *       base..HEAD (the run prints it). With --base, skips when no engine or Simulation file
 *       changed.
 *   pnpm check:engine-cpu --release [--record]
 *       Absolute: ms per trial per household against scripts/ratchets/engine-cpu.json, on its
 *       host only. Fails over RELEASE_LIMIT. `--record` re-sets the file, once per release with
 *       the owner's OK.
 *
 * The base runs in a temporary worktree (or the --base-dir checkout) with HEAD's copy of the
 * measure, so both sides time the same steps. Its node_modules is HEAD's when the lockfiles
 * match, else its own install.
 */
import { execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs";
import { hostname, tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { median } from "./median";
import { trailerValues } from "../check-commit";
import { PERF_RAISE, readPerfRaise, type PerfRaise } from "./perf-raise";

const PAIRED_LIMIT = 0.1;
const RELEASE_LIMIT = 0.15;
const ROUNDS = 5;
const BASELINE_FILE = "scripts/ratchets/engine-cpu.json";
const MEASURE = "tests/benchmarks/engine-cpu.test.ts";
/** A change under these paths can change the engine's work. */
const ENGINE_PATHS = [
  "src/lib/pure/engine",
  "src/lib/pure/simulation",
  "src/server/services/simulation",
];

/** Each household's CPU ms for one run of the measure. */
export type Measured = Record<string, { cpuMs: number; trials: number }>;
type Baseline = {
  host: string;
  trials: number;
  msPerTrial: Record<string, number>;
};
type Verdict = { ok: boolean; lines: string[] };

const total = (m: Measured) =>
  Object.values(m).reduce((sum, h) => sum + h.cpuMs, 0);

/** Over the limit by more than float error: +10% exactly passes. */
const over = (change: number, limit: number) =>
  Math.round(change * 1e6) > Math.round(limit * 1e6);

const percent = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

/**
 * Each round's slowdown is HEAD's total over the base's, both run at once; the gate reads the
 * median. A `Perf-raise:` in the range lifts the limit to its N.
 */
export function pairedVerdict(
  rounds: { base: Measured; head: Measured }[],
  raise?: PerfRaise,
): Verdict {
  const slowdowns = rounds.map((r) => total(r.head) / total(r.base) - 1);
  const middle = median(slowdowns);
  const lines = rounds.map(
    (r, i) =>
      `round ${i + 1}: base ${Math.round(total(r.base))} ms, HEAD ${Math.round(total(r.head))} ms, ${percent(slowdowns[i]!)}`,
  );
  const needed = over(middle, PAIRED_LIMIT);
  const limit =
    needed && raise
      ? Math.max(PAIRED_LIMIT, raise.percent / 100)
      : PAIRED_LIMIT;
  const ok = !over(middle, limit);
  const allowed =
    needed && raise && ok
      ? `, allowed by Perf-raise: ${raise.item} +${raise.percent}%, ${raise.reason}`
      : "";
  lines.push(
    `Engine CPU, paired median ${percent(middle)} (fails over ${percent(limit)}): ${ok ? "ok" : "FAILED"}${allowed}.`,
  );
  return { ok, lines };
}

/** Each household's median ms per trial over the runs. */
export function msPerTrial(runs: Measured[]): Record<string, number> {
  const keys = Object.keys(runs[0] ?? {});
  return Object.fromEntries(
    keys.map((k) => [
      k,
      Number(median(runs.map((r) => r[k]!.cpuMs / r[k]!.trials)).toFixed(2)),
    ]),
  );
}

/** Each household against its recorded ms per trial; another host's numbers don't compare. */
export function releaseVerdict(
  recorded: Baseline,
  measured: Record<string, number>,
  host: string,
): Verdict {
  if (host !== recorded.host)
    return {
      ok: false,
      lines: [
        `Engine CPU, release: not run: this is ${host}, ${BASELINE_FILE} is for ${recorded.host}.`,
      ],
    };
  let ok = true;
  const lines = Object.entries(recorded.msPerTrial).map(([key, was]) => {
    const now = measured[key];
    if (now === undefined) {
      ok = false;
      return `${key}: not measured, ${was} ms per trial recorded: FAILED`;
    }
    const change = now / was - 1;
    const failed = over(change, RELEASE_LIMIT);
    if (failed) ok = false;
    return `${key}: ${now} ms per trial, ${was} recorded, ${percent(change)}${failed ? ": FAILED" : ""}`;
  });
  lines.push(
    `Engine CPU, release (fails over ${percent(RELEASE_LIMIT)} per household): ${ok ? "ok" : "FAILED"}.`,
  );
  return { ok, lines };
}

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();

/** Runs the measure in `root`; resolves to the households it measured. */
function measure(root: string, label: string): Promise<Measured> {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "engine-cpu-"));
  const out = path.join(dir, "out.jsonl");
  const vitest = path.resolve(root, "node_modules/.bin/vitest");
  const args = ["run", "--project=benchmarks", MEASURE];
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(vitest, args, {
      cwd: root,
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        ENGINE_CPU_OUT: out,
        ENGINE_CPU_LABEL: label,
        ENGINE_CPU_REPS: process.env.ENGINE_CPU_REPS ?? "2",
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0)
        return reject(new Error(`engine-cpu: ${label} exited ${code}`));
      const seconds = Math.round((performance.now() - start) / 1000);
      console.log(`engine-cpu: ${label} measured in ${seconds} s`);
      const line = fs.readFileSync(out, "utf8").trim().split("\n").pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
      resolve((JSON.parse(line) as { measured: Measured }).measured);
    });
  });
}

/** Gives a base checkout HEAD's copy of the measure and a node_modules. */
function prepareBase(root: string) {
  fs.mkdirSync(path.dirname(path.join(root, MEASURE)), { recursive: true });
  fs.copyFileSync(MEASURE, path.join(root, MEASURE));
  if (fs.existsSync(path.join(root, "node_modules"))) return;
  const lock = (dir: string) =>
    fs.readFileSync(path.join(dir, "pnpm-lock.yaml"), "utf8");
  if (lock(root) === lock("."))
    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
    );
  else
    execFileSync("pnpm", ["install", "--frozen-lockfile"], {
      cwd: root,
      stdio: "inherit",
    });
}

/** The base checked out beside HEAD in a temporary worktree. */
function baseTree(rev: string): { root: string; remove: () => void } {
  const root = fs.mkdtempSync(path.join(tmpdir(), "engine-cpu-base-"));
  git("worktree", "add", "--detach", root, rev);
  const remove = () => git("worktree", "remove", "--force", root);
  try {
    prepareBase(root);
  } catch (error) {
    remove();
    throw error;
  }
  return { root, remove };
}

/** The largest well-formed raise among commit messages (a malformed one is check-commit's to report). */
export function raiseInRange(messages: string[]): PerfRaise | undefined {
  const raises = messages
    .flatMap((message) => trailerValues(message, PERF_RAISE))
    .flatMap((value) => readPerfRaise(value) ?? []);
  return raises.reduce<PerfRaise | undefined>(
    (largest, raise) =>
      !largest || raise.percent > largest.percent ? raise : largest,
    undefined,
  );
}

/** The largest `Perf-raise:` among the commits after `base`. */
function raiseSince(base: string) {
  const log = git("log", "--no-merges", "--format=%B%x00", `${base}..HEAD`);
  return raiseInRange(log.split("\0"));
}

async function pairedRounds(
  baseRoot: string,
  raise?: PerfRaise,
): Promise<Verdict> {
  const rounds: { base: Measured; head: Measured }[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    const baseFirst = i % 2 === 0;
    const [firstRoot, secondRoot] = baseFirst
      ? [baseRoot, "."]
      : [".", baseRoot];
    const first = measure(firstRoot, baseFirst ? "base" : "head");
    first.catch(() => undefined); // Promise.all below reports it
    await new Promise((r) => setTimeout(r, 3000));
    const second = measure(secondRoot, baseFirst ? "head" : "base");
    const [a, b] = await Promise.all([first, second]);
    rounds.push(baseFirst ? { base: a, head: b } : { base: b, head: a });
    console.log(`engine-cpu: round ${i + 1} of ${ROUNDS} done`);
  }
  return pairedVerdict(rounds, raise);
}

/** `--base-dir` names a base checkout already on disk (a runner copy has no git). */
async function paired(base: string | undefined, baseDir?: string) {
  if (baseDir) {
    prepareBase(baseDir);
    return pairedRounds(baseDir, base ? raiseSince(base) : undefined);
  }
  base ??= git("merge-base", "origin/main", "HEAD");
  if (!git("diff", "--name-only", base, "HEAD", "--", ...ENGINE_PATHS))
    return {
      ok: true,
      lines: [
        `Engine CPU, paired: no engine or Simulation file changed since ${base.slice(0, 8)}.`,
      ],
    };
  const tree = baseTree(base);
  try {
    return await pairedRounds(tree.root, raiseSince(base));
  } finally {
    tree.remove();
  }
}

async function release(record: boolean): Promise<Verdict> {
  const runs: Measured[] = [];
  for (let i = 0; i < ROUNDS; i++)
    runs.push(await measure(".", `release ${i + 1}`));
  const measured = msPerTrial(runs);
  if (record) {
    const baseline: Baseline = {
      host: hostname(),
      trials: Object.values(runs[0]!)[0]!.trials,
      msPerTrial: measured,
    };
    fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(baseline, null, 2)}\n`);
    return {
      ok: true,
      lines: [
        `${BASELINE_FILE} re-set on ${baseline.host}: ${JSON.stringify(baseline)}`,
      ],
    };
  }
  const recorded = JSON.parse(
    fs.readFileSync(BASELINE_FILE, "utf8"),
  ) as Baseline;
  return releaseVerdict(recorded, measured, hostname());
}

async function main(argv: string[]): Promise<number> {
  const option = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const verdict = argv.includes("--release")
    ? await release(argv.includes("--record"))
    : await paired(option("--base"), option("--base-dir"));
  for (const line of verdict.lines)
    (verdict.ok ? console.log : console.error)(line);
  return verdict.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
