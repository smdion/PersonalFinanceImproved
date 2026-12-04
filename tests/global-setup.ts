/**
 * Runs once before any test file. Rebuilds the Monte Carlo worker bundle
 * (`monte-carlo-worker.js`, gitignored) so tests that spawn the real
 * worker — tests/server/services/simulation/monte-carlo-worker-client.test.ts — run
 * today's engine code, not a stale bundle left over from an older
 * `pnpm dev`, and so a clean checkout (CI) has it at all. esbuild takes
 * well under a second, so always rebuilding beats a staleness check.
 * It writes the engine hash too (`src/lib/generated/engine-hash.ts`, also
 * gitignored), which the projection cache imports.
 */
import { execFileSync } from "node:child_process";

export default function setup() {
  // Output to stderr only, so stdout stays vitest's own (its JSON reporter
  // writes there).
  for (const script of ["engine-hash", "build:mc-worker"])
    execFileSync("pnpm", ["-s", script], {
      stdio: ["ignore", process.stderr, process.stderr],
    });
}
