# Test Suite

```bash
pnpm test             # unit + integration (Vitest), benchmarks excluded
pnpm test:benchmarks  # engine vs published research (slower)
pnpm test:coverage    # with coverage report (coverage/)
pnpm test:stress      # property tests at 200 runs
pnpm test:e2e         # Playwright (needs a running app; PLAYWRIGHT_BASE_URL to override :3000)
pnpm vitest run tests/pure/engine   # one area — prefer this while working
```

Tests mirror the source layout; to see what covers a module, look in the matching `tests/` folder.

## Suites

| Folder                                         | What it tests                                                                                                                                                                                                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pure/<area>/`, `pure/engine/`                 | `src/lib/pure/` business logic, no DB, no network (RULES.md § Pure Business Logic Boundary): every calculator and the engine; unit tests, snapshot fixtures, property-based invariants, retirement-scope invariance, spending strategies |
| `benchmarks/`                                  | The engine against Trinity Study, cFIREsim, asset-class assumptions, glide paths, tax accuracy (own Vitest project)                                                                                                                      |
| `routers/`                                     | tRPC procedures called directly against an isolated SQLite DB, incl. permission enforcement                                                                                                                                              |
| `baseline/`                                    | Behavior baseline (v0.10.x): every router query's numbers for 17 invented households, SQLite and PostgreSQL, and the rows sync writes                                                                                                    |
| `helpers/`                                     | Support files only, no tests: `db-harness.ts` (a test database), `setup-mocks.ts`, `child-failure.ts` (a failed child's error), and shared inputs (salary entry, tax data, goal client, IRS limit caps, a Performance household)         |
| `components/`, `hooks/`, `accessibility/`      | UI behavior (Testing Library), hooks (`renderHook`), axe-core checks                                                                                                                                                                     |
| `config/`                                      | Account-type config, IRS limits, RMD tables, tax-data freshness and completeness                                                                                                                                                         |
| `db/`                                          | Schema, migrations, dialect parity, backup transforms, reference data                                                                                                                                                                    |
| `integration/`                                 | Zod schemas, backup round-trip through the real version logic, the engine's ledger proof on seeded households                                                                                                                            |
| `lint/`                                        | RULES.md sweeps over the source (hardcoded categories, tax tables outside config, re-declared constants, theme, …)                                                                                                                       |
| `budget-api/`, `simplefin/`, `sec/`, `tiingo/` | External clients and sync logic                                                                                                                                                                                                          |
| `server/`, `utils/`, `scripts/`, `edge-cases/` | Auth callbacks, server reads and services (`server/data/`, `server/services/<area>/`), utilities, repo scripts, extreme inputs                                                                                                           |
| `e2e/`                                         | Playwright smoke tests and the privacy-mode leak scan                                                                                                                                                                                    |

**Coverage** is scoped to `src/server/**` and, under `src/lib/`, `config`, `budget-api`, `db`, `pure`, `simplefin`, `env.ts` and four named `utils` files (`vitest.config.ts`). Components, hooks, `tax-data`, `auth`, `sec` and `tiingo` aren't measured; thresholds in `vitest.config.ts`: statements 85%, branches 70%, functions 80%, lines 85%.

## Suites worth knowing

- **`pure/engine/engine-snapshot.test.ts`** — ~70 regression pins: what the code produced when each was written, not reviewed answers; each pins key figures (`toBe`) and a metrics snapshot. A failure reads "sustainable withdrawal changed from X to Y". Every fixture must have consistent starting money (see below).
- **`pure/engine/engine-golden.test.ts`** — the engine's golden fixtures: whole projections worked by hand year by year. Each review is recorded in `pure/engine/reviewed.json`, keyed by the sha256 of the fixture's engine input; a changed input fails until its figures are re-derived and the new hash recorded (no date check).
- **`pure/engine/unreached-paths.test.ts`** — invented-household cases for engine paths no baseline household reaches (RMD excess with a Social Security surplus, per-owner RMD rows, QCD, IRMAA on top, a conversion year with NIIT, the rate ceiling, a gap year 0, the rarer eligibility reasons); each proves it reached its branch, then pins the year and every account's draw in `pure/engine/__pins__/` (`LEDGR_BASELINE_WRITE=1` writes it).
- **`pure/engine/engine-invariants.test.ts`** — property-based ([fast-check](https://github.com/dubzzz/fast-check)): balance conservation, limits never exceeded, phases never reverse, non-negative tax, generated inputs consistent with themselves. 20 runs by default; `FAST_CHECK_NUM_RUNS` for more.
- **`pure/retirement/retirement-scope-invariance.test.ts`** — adding $1M of Portfolio money (or saving into it) changes no retirement answer.
- **`lint/violations.test.ts`** — the RULES.md sweeps; numbered rules in its header.
- **`**/answer-key-*.test.ts`** — the answer key: figures worked by hand from the published rules, each with its derivation and source beside it, titled `<area>/<id> [CALCULATIONS row]`; [CALCULATIONS.md](CALCULATIONS.md)'s Tested column counts them per row (`pnpm docs:update`). Helpers in `fixtures/answer-key.ts` (`cents`, `ledgerRow`, `xfail`, `runOneYear`). An expected failure is `it.fails` naming the release and TODO item that fix it (`v0.11 …`), with today's figure pinned beside it; `lint/answer-key.test.ts` enforces the naming and unique ids. `lint/calculations-law-year.test.ts` fails when a newer tax year ships than CALCULATIONS' tax-law rows were checked for, or a shipped year lacks a whole-return case for a filing status.
- **`baseline/router-baseline.test.ts`** — the v0.10.x behavior baseline: each household seeded through the write procedures, every query called with the clock fixed, its numbers (never text) compared with `baseline/__baseline__/`; `sync-writes.test.ts` pins the rows a replayed YNAB or Actual sync writes and the preview it then shows, `finalize-writes.test.ts` the rows `performance.finalizeYear` writes (`baseline/__sync__/`; one variant takes the no-snapshot, existing-next-year, year-end-update and re-finalize paths), `conversion-variant.test.ts` the projection of a converting variant of screens-e2e D (Roth conversions, their tax from a Retirement brokerage, an IRA in parts per owner, RMD smoothing; `baseline/__sync__/conversion/`), and `projection-text.test.ts` the engine result's warnings, strings and flags, and those of the Simulation and Coast FIRE rows (`baseline/__text__/`); `pins-postgres.test.ts` runs the added pins on PostgreSQL against the same files. `screens.test.tsx` (v0.10.4) pins what 17 pages show for three of the households (`baseline/__screens__/`): each page mounted in happy-dom, its queries answered by the same procedures on the seeded household, its visible text in document order. A structural commit leaves those files byte-identical (the rule is in the test's header); `LEDGR_BASELINE_WRITE=1` rewrites them only when a deleted procedure's files go.
- **The router suite on PostgreSQL** (v0.10.5) — CI's PostgreSQL job (part `routers`) runs `tests/routers/` with `LEDGR_ROUTER_DIALECT=postgres` and a throwaway `TEST_DATABASE_URL`: each caller gets its own database copied from a migrated template, the procedures run on the PostgreSQL schema, and the seed helpers keep their SQLite shape over the same database (`routers/postgres-router-db.ts`). Its failures must be exactly `routers/postgres-known-failures.json`, each with its reason (`scripts/check-router-postgres.ts`); the list only shrinks. A decimal column reads without trailing fractional zeros on both dialects (`"300"`, never `"300.00"`: `lib/db/pg-decimal.ts`, `lib/db/sqlite-decimal.ts`), so a router test pins the plain text.
- **`integration/frozen-backups.test.ts`** (v0.10.5) — the backup each release since v0.8.15 wrote for the dual-income-family demo household, by that release's own code (`fixtures/frozen-backups/`, frozen, never regenerated; a release adds its file), restored through today's ladder: every household row back by id, the main pages' figures as `figures.json` pins them, and every release restoring to the newest one's rows except where the demo itself changed.
- **`integration/ledger-proof.test.ts`** — the engine's three tracks (tax buckets, categories, account parts) agree to the cent at the seed and every settled point, no part is ever below $0, and every draw lands on parts, counted by `vi.mock` wrappers around the engine's own functions (`integration/ledger-proof/counters.ts`) over the 17 baseline households and e2e-dc (each projection equal to its pin, and its Simple-mode Simulation), a 100-trial Simulation, the fast-check generators at a fixed seed and the synthetic-category household; a failure names its first site, and every counter must be exercised.
- **`accessibility/axe.test.tsx`** (v0.10.4) — axe-core over every page the screens baseline mounts, for its three households, mounted the same way. Each page's violations, counted by rule in elements, must equal `accessibility/axe-baseline.json`, which only shrinks: a fix lowers its count in the same commit, and a new violation is fixed, not recorded (`LEDGR_BASELINE_WRITE=1` rewrites it). `color-contrast` is off, since happy-dom can't compute it. `chart-frame-axe.test.tsx` runs axe on `ChartFrame` with a chart drawn, which the page mounts never reach.
- **`e2e/keyboard.spec.ts`** (v0.10.4) — a dialog from the keyboard: quick search opens with Ctrl+K, Tab and Shift+Tab stay inside it, Escape closes it, and focus returns to the opener. It waits for the page to settle first, in its own rate-limit bucket (`e2e/rate-limit-bucket.ts`).
- **`e2e/hydration.spec.ts`** (v0.10.4) — `/` (several times, since a mismatch is a race) and `/budget` load with no uncaught page error, a hydration mismatch (React #418) above all: the server and browser renders must match, which the layout's `HydrationBoundary` over the shell's queries (`prefetchForShell()`) keeps true.
- **`e2e/privacy-mode.spec.ts`** — every route with the privacy cookie set must show no `$<digit>`; server HTML must carry no amounts.
- **`e2e/first-run.spec.ts`** — a fresh install signs in: the first local admin is created on /login and the onboarding wizard runs to Done, no `DEMO_ONLY`. Runs only inside `scripts/ci-image-boot.sh` (CI pushes), against the real image booted from each sample compose file on an empty volume.

## Fixtures and harnesses

| File                                  | Provides                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pure/fixtures/engine-fixtures.ts`    | `makeTaxBuckets`, `makeAccountBalances`, config factories; **`consistentStart`** (keeps buckets and per-category balances in step when a test sets one) and **`withConsistentStart`** (the same, as the engine input)                                                                                                      |
| `pure/fixtures/engine-input.ts`       | **`engineInput`**, `FixtureInput`: a fixture's buckets, per-category balances and accounts as the engine's one starting input, its account parts (synthetic parts when it holds no account)                                                                                                                                |
| `pure/fixtures.ts`                    | Synthetic household (Person A $120k, Person B $110k): brackets, contribution specs, paycheck inputs                                                                                                                                                                                                                        |
| `benchmarks/benchmark-helpers.ts`     | `makeStandardInput`, `makeTrinityInput`, `makePureGrowthInput`, `makeMCInput`, asset classes, correlations, glide paths, tolerances                                                                                                                                                                                        |
| `benchmarks/history-replay.ts`        | `replayGrid()`: the simulation spec § 11.6 30-year grid replayed through the engine from `cfiresim-export.csv` (answer key K15 and the behavior baseline in `behavior-baseline-replay-grid.ts`)                                                                                                                            |
| `routers/setup.ts` + `setup-mocks.ts` | `createTestCallerFor(routes)` — isolated SQLite DB with migrations and seed, the clock held at `TEST_NOW` (2026-03-07, the baseline's) unless the test fakes its own or passes `{ realTime: true }`; `adminSession`, `viewerSession`, `createViewerSessionWithPermissions([...])`; seed helpers (`seedStandardDataset`, …) |
| `routers/setup-app.ts`                | `createTestCaller()` over the full app router, for tests that cross most routers                                                                                                                                                                                                                                           |
| `fixtures/`                           | Milestone, profile and contribution-row fixtures shared across suites                                                                                                                                                                                                                                                      |

Fixtures use invented data only — never a real household's figures.

## Patterns

- **Snapshot** — engine, Monte Carlo and brokerage-goal outputs; `roundDeep()` removes float noise.
- **Property-based** — invariants for any valid input.
- **Benchmark** — published research within stated tolerances.
- **Router integration** — call procedures directly; check permission gates with viewer sessions.
- **Lint-as-test** — source sweeps enforce RULES.md.
- **E2E smoke** — pages load and navigate. In CI they run against a standalone build with SQLite, `DEMO_ONLY=true` and an empty database; locally against a real database some checks (privacy scan, YNAB card) depend on the data.
- **PostgreSQL** — CI's `postgres` job (a PostgreSQL 16 service) migrates the empty database (`pnpm db:migrate`), checks its primary keys, foreign keys and indexes against `scripts/constraints/<dialect>.txt` on both dialects (`pnpm check:constraints`; `--write` rewrites the list when a migration changes one on purpose), then runs the files that need PostgreSQL, each in its own named step: `routers/demo-postgres.test.ts` (a demo profile and data calls through the real middleware; demo schemas exist only on PostgreSQL; `DEMO_ONLY=true`), `routers/fresh-install-postgres.test.ts`, and `routers/seeded-postgres.test.ts` (each demo household seeded into `public`: every page's main read, a transaction, and the backup round trip through `scripts/export-backup.ts` and `scripts/import-backup.ts`). They share `routers/setup-postgres.ts` and run only when `TEST_DATABASE_URL` names a throwaway database ending in `_test` (they drop its schemas); elsewhere they skip.

## Updating snapshots

When engine output changes on purpose:

```bash
pnpm vitest run tests/pure/engine/engine-snapshot.test.ts -u
```

Name each test file to re-record. A bare `-u` re-records every snapshot in the suite. Put `-u` after the files. It takes an optional value, so a file after it runs the whole suite. `-u` writes each named file's `__snapshots__/<file>.snap` and rewrites its inline snapshots (`toMatchInlineSnapshot`) in the test file itself. Never write a `.snap` file by hand. When tests run on another machine, run the command there and copy back only those files.

The pinned `toBe` figures don't update with `-u` — change them from the failure messages. Review the snapshot diff and explain the change in the commit. A golden fixture (`engine-golden.test.ts`) never updates this way: its figures change only when re-derived by hand.

When the behavior baseline is rewritten on purpose (`LEDGR_BASELINE_WRITE=1`, v0.11's figure fixes), `pnpm tsx scripts/baseline-diff.ts [<rev>]` prints what moved, one line per figure: `household H, procedure P, field F: $A → $B` (`--limit N`, default 200). Put its last line and the figures that matter in the commit body: check-commit requires it on a figure commit (CONTRIBUTING § Commit rules, Figure commits).

## Time zone, sampled sweeps and benchmarks

- The suite runs in UTC (`vitest.config.ts`). `pnpm test:tz` reruns the date-heavy files (dates, ages, pay periods, net-worth history) in America/Chicago (`LEDGR_TEST_TZ`); CI's `unit-tz` job and `pnpm check:release` run it.
- The clock is fixed too: every test file starts at one instant (`tests/setup-clock.ts`, `TEST_NOW`, 2026-11-10 17:00 UTC) and runs on from there at real speed, so a commit gives the same results on any day. Only `Date` is shifted; a test's own `vi.useFakeTimers()` still wins. `LEDGR_TEST_NOW` moves the start; `pnpm test:year-end` runs `test:tz` at 23:30 on Dec 31 and 00:30 on Jan 1 in Chicago, nightly in `.github/workflows/year-end-clock.yml`. `pnpm check:tax-params` blocks only a change to the tax data (CI passes `--base`); on any other change a missing year is a warning, and the weekly `tax-data-freshness.yml` run fails while it lasts.
- The two migrator replay suites (`db/v090-squash-upgrade`, `db/sqlite-replay-recreate`) take the first and last journal points and four seeded others per run (`tests/helpers/journal-sample.ts`) and print the seed; `LEDGR_SWEEP_SEED=<seed>` reruns a failure, `LEDGR_FULL_MIGRATOR_SWEEP=1` runs every point, as the weekly `migrator-sweep` workflow does.
- The load-sensitive benchmarks (`cfiresim-comparison`, `trinity-study`, `monte-carlo-properties`) carry their own timeouts. A timeout is "unknown", never a pass: CI's benchmark job lists timeouts apart from assertion failures in the job summary (`scripts/vitest-failures.ts`).
- CI's `perf` job runs two work gates. `pnpm check:page-work` counts each page's SQL statements and engine runs exactly, with the clock stopped (`--now`). `pnpm check:engine-cpu` times `tests/benchmarks/engine-cpu.test.ts` against the merge base, both side by side in alternating rounds. `check:batch` runs both. `check:release` runs `check:engine-cpu --release` on the host `scripts/ratchets/engine-cpu.json` names. On any other host it reports "not run".

## Violations to Watch For

- A router computing budget expenses with a different column index
- A page showing salary/pay-schedule/W-4 data that doesn't come from a
  Salary Profile entry via `resolveCompensation()` /
  `mergeSalaryProfileJobFields()` (profile-aware) — `jobs` has no such
  columns left to read
- A pinned salary being treated as excluding bonus, or total compensation
  computed anywhere other than `resolveCompensation()`
- Any field of `SalaryEntry` reappearing in a Contribution Profile
  active-field bucket — the `jobs` bucket there is deleted, only
  `contributionAccounts`/`deductions` remain; any per-job bucket; any second
  bonus-contribution gate besides `takesFromBonusCheck`; an inline
  `isPayrollDeducted ?? jobId !== null` outside `payrollElection()`
  (`row-pay.ts`, the saved election the account editors show), or money
  reading that election instead of `isPaidThroughPayroll()` (`bonus.ts`,
  which also reads a joint account with no job as outside payroll)
- A salary figure displayed as a Contribution Profile statistic
- A job's `payPeriod`/`w4FilingStatus`/etc. treated as `undefined` meaning
  the same thing as `0`/`false`/a guessed default, instead of "incomplete —
  exclude, don't guess"
- A fallback value that silently replaces missing data
- Two routers fetching the same data independently
- A What-If sandbox value that leaks into another page or into the active profiles
- Logic, wording or UI that treats one profile as a baseline ("Main", "default", "not active — viewing", "changed from main")
- Prose that breaks RULES § Writing: "should" or "may" in a rule, a sentence over 25 words, passive voice, or one word in two meanings
- User-facing text that says "pin/pinned" (say active or set), "override" (say set, changed, changes by year, month changes), "customized"/"customize" (say set or changed), or "Monte Carlo"/"MC" (say Simulation). Code names may keep them.
- A metric (wealth score, FI progress, tax location, etc.) computed via different code paths on different pages
- A router calling `getLatestSnapshot()` for year-level data instead of reading from `buildYearEndHistory()`
- A procedure computing mortgage balance, cash, or salary independently when `YearEndRow` already provides it
- Tax location data derived from account type config instead of stored/snapshot data
- A component or router with `if (category === '401k')` or similar string check
- A local label map duplicating what exists in `src/lib/config/`
- A `{ MFJ: <figure>, Single: <figure>, HOH: <figure> }` tax-figure table (rates, thresholds, bracket data) declared outside `src/lib/config/` instead of imported from a config module (`tests/lint/violations.test.ts` rule 23)
- A local `const` re-declaring an ALL_CAPS name already exported from `src/lib/constants.ts` or a `src/lib/config/` module, instead of importing it (rule 24)
- A hardcoded `['401k', '403b', 'hsa', 'ira', 'brokerage']` array instead of `getAllCategories()`
- A new account type requiring code changes beyond one config entry
- A router or component using `displayName ?? accountLabel` inline instead of `accountDisplayName()`
- A component appending `(Owner)` suffix separately — owner is already in `accountLabel`
- A direct read of `perf.accountLabel` for display instead of `accountDisplayName(perf)`
- Snapshot rows displayed flat instead of grouped by performance account
- Sub-row showing raw `accountType` (e.g., "ira", "brokerage") when `subType` ("Rollover", "Employer Match") is available
- Owner name shown on every sub-row instead of only on joint accounts with multiple owners
- New financial logic added directly in `engine/projection.ts` instead of a dedicated module
- An engine module importing from another engine module's internals instead of using the barrel export
- Override logic implemented inline in a module instead of using `override-resolution.ts`
- Balance manipulation without using `balance-utils.ts` / `balance-deduction.ts` utilities
- `parentCategory === "Retirement"` / `=== "Portfolio"` instead of `isRetirementMoney()` / `isRetirementParent()` / `isPortfolioParent()`
- `taxType === "preTax"` or `=== "roth"` instead of config predicates (`isTaxFree()`, etc.)
- `strategy === "fixed"` or another withdrawal-strategy key instead of a property of the strategy's config entry (`tests/lint/violations.test.ts` rule 28)
- Hardcoded performance category strings (`"401k/IRA"`, `"HSA"`, `"Brokerage"`) instead of constants from display-labels (`display-labels/performance.ts`)
- A hardcoded category sort order in a component instead of importing from config
- `useState("401k")` or other hardcoded account type defaults in form components
- Inline `.toFixed(N) + '%'` or `'$${n/1000}k'` instead of `formatPercent()` / `compactCurrency()`
- A mutation using `z.string()` for financial amounts instead of `zDecimal`
- A mutation using `z.string().min(1)` for `accountType` instead of `z.enum(accountCategoryEnum())`
- A helper function calling `new Date()` internally when it should accept `asOfDate` as a parameter
- A UI permission check (`hasPermission`) that doesn't match the router procedure type
- An API route that bypasses `DEMO_ONLY` checks
- A numeric fallback (`0.04`, `0.07`, `200000`) that doesn't reference its constant from `constants.ts`
- Stored computed values without a documented sync/cascade mechanism
- Business logic (math, validation, aggregation) written inline in a `.transaction()` callback or a router procedure handler instead of extracted to `src/lib/pure/`
- A display rule, label mapping, or formula reimplemented in a second component instead of importing the existing function
- A local hex/Tailwind color value for a chart series or a status/severity indicator instead of an export from `colors.ts`
- A new `lib/pure/` function, hook, or `components/ui/` primitive merged with zero call sites
- A plan-wide date shown as an age, or an unnamed or averaged age on a plan-wide figure
- An external response cast with `as` instead of parsed at the boundary
- A budget feature, fix or test that covers only one of YNAB and Actual
