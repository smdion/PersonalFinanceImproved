/**
 * The router suite on PostgreSQL runs under vitest's timeouts for that
 * dialect (vitest.config.ts). Each caller's database is created from a
 * template and dropped with a checkpoint, which a busy runner's disk can
 * hold for far longer than the SQLite-sized 10 s hook and 15 s test limits;
 * a file's first hook or first test failed there while passing alone
 * (PGFLAKE). The runner's own `--hookTimeout` flag never reached the
 * projects (vitest forwards only some CLI options to them: not
 * `hookTimeout`), so the limits live in the config.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";

/** The limits this worker runs with, from vitest's worker state. */
function workerConfig() {
  return z
    .object({
      config: z.object({ hookTimeout: z.number(), testTimeout: z.number() }),
    })
    .parse(Reflect.get(globalThis, "__vitest_worker__")).config;
}

describe("router suite timeouts on PostgreSQL", () => {
  it.skipIf(!ROUTERS_ON_POSTGRES)(
    "hooks and tests get 60 s, whatever the CLI passes",
    () => {
      const { hookTimeout, testTimeout } = workerConfig();
      expect(hookTimeout).toBe(60_000);
      expect(testTimeout).toBe(60_000);
    },
  );
});
