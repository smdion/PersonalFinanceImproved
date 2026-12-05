import { defineConfig } from "vitest/config";
import path from "path";

// Pin the test timezone. `Date` parsing/formatting of bare date-only
// strings ("2025-01-15") is timezone-dependent, so an unpinned suite gives
// different results on a US-timezone dev laptop vs. a UTC CI runner —
// exact-value engine snapshots and localStorage-date-key tests have both
// silently disagreed that way. UTC keeps every run deterministic and
// matches CI; production correctness for real (US) users is enforced
// separately by the `date.ts` helpers + the no-raw-toISOString-date lint
// rule (tests/lint/violations.test.ts), not by the test clock.
// `pnpm test:tz` reruns the date-heavy files in America/Chicago
// (LEDGR_TEST_TZ), where a date-only string's day differs from UTC's.
process.env.TZ = process.env.LEDGR_TEST_TZ ?? "UTC";

// Newer Node ships its own native localStorage (Web Storage API), which
// jsdom 29 defers to on Node versions that have it instead of using its
// own implementation. Without a backing file, Node's native localStorage
// is a non-functional stub (window.localStorage is undefined) — pass
// --localstorage-file so it actually works under jsdom in tests. Feature
// -detected via allowedNodeEnvironmentFlags (not a version-number check)
// since older Node (still used by some local dev setups) doesn't
// recognize the flag at all and errors out on an unknown option.
const execArgv = process.allowedNodeEnvironmentFlags.has("--localstorage-file")
  ? [
      `--localstorage-file=${path.resolve(__dirname, ".vitest-localstorage.json")}`,
    ]
  : [];

const routersOnPostgres = process.env.LEDGR_ROUTER_DIALECT === "postgres";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  test: {
    globals: true,
    // Bumped from 10000: a handful of tests (full-repo static-analysis
    // scans in tests/lint/violations.test.ts, real double-computation
    // cache tests in tests/routers/projection-coverage.test.ts) are
    // comfortably under 10s on typical hardware but marginal under a
    // loaded/shared CI runner or coverage instrumentation — timed out
    // there, not a correctness issue. A genuine hang still fails
    // regardless of 10s vs 15s; this just adds headroom for load
    // variance rather than masking anything.
    // The router suite on PostgreSQL creates and drops a database per
    // caller, which a busy runner's disk can hold for a minute. The
    // runner's CLI flags don't reach the projects, so the limits are here.
    testTimeout: routersOnPostgres ? 60000 : 15000,
    ...(routersOnPostgres && { hookTimeout: 60000 }),
    // Every core: router tests wait on SQLite I/O (all 4 cores ~12% faster).
    // Projects inherit this via `extends: true`; the CLI's --maxWorkers never
    // reaches them, so cap a run with VITEST_MAX_WORKERS=N.
    maxWorkers: "100%",
    globalSetup: ["tests/global-setup.ts"],
    execArgv,
    // Most of the suite (server/routers/pure/db/helpers/etc.) is
    // pure Node logic that never touches the DOM. Only the files that
    // actually render components/hooks or assert on DOM output need jsdom —
    // paying jsdom's setup cost for every file was a measured chunk of the
    // suite's wall time. Split into projects so each file only pays for the
    // environment it needs. `tests/benchmarks/**` gets its own project (not
    // folded into `node`) so it can be excluded from the default run via
    // `--project=!benchmarks` (a plain CLI --exclude doesn't apply per-
    // project once `projects` is used) while still running via its own
    // `pnpm test:benchmarks` script.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          setupFiles: ["tests/setup-clock.ts"],
          include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
          // The extglob negation below excludes every file under
          // tests/components except the two that test exported pure
          // helpers, not rendered components — those don't need jsdom and
          // are handled by this project instead.
          exclude: [
            "tests/components/**/!(portfolio-quick-look-stats|projection-utils).test.ts*",
            "tests/hooks/**",
            "tests/accessibility/**",
            "tests/benchmarks/**",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "benchmarks",
          environment: "node",
          include: ["tests/benchmarks/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "jsdom",
          // happy-dom, not jsdom: same DOM APIs for what these tests use, a
          // fraction of jsdom's per-file setup cost (the project keeps its
          // name so --project=jsdom scripts still work).
          environment: "happy-dom",
          setupFiles: ["tests/setup-clock.ts", "tests/setup-component.ts"],
          include: [
            "tests/components/**/*.test.ts",
            "tests/components/**/*.test.tsx",
            "tests/hooks/**/*.test.ts",
            "tests/accessibility/**/*.test.ts",
            "tests/accessibility/**/*.test.tsx",
          ],
          exclude: [
            "tests/components/portfolio-quick-look-stats.test.ts",
            "tests/components/retirement-projection/projection-utils.test.ts",
          ],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/config/**",
        "src/lib/budget-api/**",
        "src/lib/db/**",
        "src/lib/pure/**",
        "src/lib/simplefin/**",
        // src/lib/utils/** is file-by-file. Add utility files here as they
        // get first-class tests. Files not listed are NOT counted toward
        // coverage (neither numerator nor denominator), so gaps stay visible
        // when you audit the exclude list rather than drifting silently.
        "src/lib/utils/format.ts",
        "src/lib/utils/math.ts",
        "src/lib/utils/date.ts",
        "src/lib/utils/date-keys.ts",
        // src/lib/env.ts — production env invariants (CRON_SECRET,
        // ENCRYPTION_KEY, DEMO_ONLY + NEXT_PHASE carve-outs from v0.5.0).
        // Load-bearing at container boot.
        "src/lib/env.ts",
        "src/server/**",
      ],
      exclude: [
        // Docs living next to the code (engine/ARCHITECTURE.md) — the
        // directory globs above would otherwise try to parse them.
        "**/*.md",
        // Pure type definitions — no runtime code to test
        "src/lib/types/**",
        // Auth infrastructure — auth.config.ts is edge-runtime metadata only.
        // auth.ts has its testable pure logic (assignRoleAndPermissions,
        // loadPermissionGroups) covered via tests/server/auth-callback.test.ts;
        // the rest of the file is the NextAuth handlers init which can't run
        // in vitest. Leaving auth.ts in coverage so the testable pieces count.
        "src/server/auth.config.ts",
        // Server-side tRPC caller — requires Next.js Server Component context
        "src/server/trpc-server.ts",
        // Demo router — requires Postgres pool, cookies, schema isolation
        "src/server/routers/demo.ts",
        // Router re-export barrels and documentation-only files
        "src/server/routers/index.ts",
        "src/server/routers/settings/index.ts",
        // Documentation-only (no executable statements)
        "src/server/routers/_shared.ts",
        // Data browser — all procedures use db.execute() (Postgres raw SQL)
        "src/server/routers/data-browser.ts",
        // Budget API — types and barrel re-exports
        "src/lib/budget-api/types.ts",
        "src/lib/budget-api/index.ts",
        "src/lib/budget-api/interface.ts",
        // Budget API cache — requires DB runtime for upsert/delete
        "src/lib/budget-api/cache.ts",
        // DB connection barrel — runtime pool/connection setup
        "src/lib/db/index.ts",
        // DB schema files — declarative definitions, not logic
        "src/lib/db/schema-pg.ts",
        "src/lib/db/schema-sqlite.ts",
        "src/lib/db/pg/**",
        "src/lib/db/sqlite/**",
        "src/lib/db/schema.ts",
      ],
      // The gate covers the engine and lib/pure, the code that produces the
      // figures. CI's unit shards (LEDGR_COVERAGE_SHARD) each see part of the
      // suite, so only the merged report is checked.
      ...(process.env.LEDGR_COVERAGE_SHARD
        ? {}
        : {
            thresholds: {
              "src/lib/pure/engine/**": {
                statements: 90,
                branches: 80,
                functions: 90,
                lines: 90,
              },
              "src/lib/pure/**": {
                statements: 90,
                branches: 80,
                functions: 90,
                lines: 90,
              },
            },
          }),
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // The "server-only" package throws unconditionally unless resolved
      // under Next.js's "react-server" export condition, which Vitest
      // doesn't set. Setting that condition broadly also changes how
      // `react`/`react-dom` themselves resolve (breaks `createContext` in
      // tests that use client React APIs), so alias straight to the
      // package's own no-op build instead — the same file its own
      // "react-server" condition would have selected — without touching
      // React's resolution.
      "server-only": path.resolve(
        __dirname,
        "node_modules/server-only/empty.js",
      ),
      // The migrator's source, never the db-migrate.js bundle a build leaves
      // beside it: the bundle holds its own converter registry, which a
      // test's vi.mock can't reach.
      "../../db-migrate": path.resolve(__dirname, "db-migrate.ts"),
    },
  },
});
