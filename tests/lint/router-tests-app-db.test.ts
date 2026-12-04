/**
 * A router test hands app code the app's db (`rawDb` from createTestCaller),
 * never the seed handle (`db`) cast to the app's type. On PostgreSQL the seed
 * handle is SQLite's surface over the test database: app code that branches
 * on `isPostgres()` (compat.ts, the row locks) calls `.execute` on it and
 * fails, and code that doesn't runs SQLite's query builder instead of
 * PostgreSQL's. Nor does a test replace the app db's `execute`.
 *
 * The harness files that build the two handles are exempt.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const ROUTERS = path.resolve(__dirname, "../routers");

/** Files that build a db handle themselves, each with its reason. */
const BUILDS_HANDLES: Record<string, string> = {
  "setup.ts": "createTestCaller builds `db` and `rawDb`",
  "fresh-install.test.ts":
    "the SQLite fresh install builds its own caller (not run on PostgreSQL)",
};

const SEED_HANDLE_CAST = /\bdb as (?:never|unknown as)\b/;
const REPLACES_EXECUTE = /\[\s*["']execute["']\s*\]\s*=|\.execute\s*=(?!=)/;

function* sources(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* sources(full);
    else if (/\.tsx?$/.test(e.name)) yield full;
  }
}

function offending(pattern: RegExp): string[] {
  return [...sources(ROUTERS)]
    .map((f) => path.relative(ROUTERS, f).split(path.sep).join("/"))
    .filter((rel) => !(rel in BUILDS_HANDLES))
    .filter((rel) =>
      pattern.test(fs.readFileSync(path.join(ROUTERS, rel), "utf8")),
    );
}

describe("router tests give app code the app's db", () => {
  it("no router test casts the seed handle to the app's db type", () => {
    expect(
      offending(SEED_HANDLE_CAST),
      "pass `rawDb` (createTestCaller) to app code; `db` is for the seed helpers",
    ).toEqual([]);
  });

  it("no router test replaces the app db's execute", () => {
    expect(offending(REPLACES_EXECUTE)).toEqual([]);
  });

  it("every exempt file exists", () => {
    for (const rel of Object.keys(BUILDS_HANDLES))
      expect(fs.existsSync(path.join(ROUTERS, rel)), rel).toBe(true);
  });
});
