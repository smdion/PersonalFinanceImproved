/**
 * scripts/check-router-postgres.ts: the router suite's PostgreSQL run
 * passes only when its failures are exactly the known list.
 */
import { describe, expect, it } from "vitest";
import {
  compare,
  outcomes,
  type Known,
} from "../../scripts/check-router-postgres";
import { suiteErrors } from "../../scripts/router-postgres-reporter";

const root = "/repo";
const report = (tests: [string, string, string][], broken: string[] = []) => ({
  testResults: [
    ...tests.map(([file, title, status]) => ({
      name: `${root}/${file}`,
      status,
      assertionResults: [{ ancestorTitles: ["router"], title, status }],
    })),
    ...broken.map((file) => ({
      name: `${root}/${file}`,
      status: "failed",
      message: "Cannot find module",
      assertionResults: [],
    })),
  ],
});
const known: Known = {
  reasons: { decimal: "numeric text" },
  failures: { "tests/routers/a.test.ts > router > pins 300": "decimal" },
};

function check(r: ReturnType<typeof report>, k: Known = known): string[] {
  const { tests, brokenFiles } = outcomes(r, root);
  return compare(k, tests, brokenFiles);
}

describe("check-router-postgres", () => {
  it("passes when the failures are the known ones", () => {
    expect(
      check(
        report([
          ["tests/routers/a.test.ts", "pins 300", "failed"],
          ["tests/routers/a.test.ts", "writes", "passed"],
        ]),
      ),
    ).toEqual([]);
  });

  it("fails on a new failure, a listed test that passed or didn't run, and a file that didn't run", () => {
    expect(
      check(report([["tests/routers/a.test.ts", "writes", "failed"]])),
    ).toEqual([
      "new failure on PostgreSQL: tests/routers/a.test.ts > router > writes",
      "listed but didn't run: tests/routers/a.test.ts > router > pins 300",
    ]);
    expect(
      check(report([["tests/routers/a.test.ts", "pins 300", "passed"]])),
    ).toEqual([
      "listed but passed (remove it from tests/routers/postgres-known-failures.json): tests/routers/a.test.ts > router > pins 300",
    ]);
    expect(
      check(
        report(
          [["tests/routers/a.test.ts", "pins 300", "failed"]],
          ["tests/routers/b.test.ts"],
        ),
      ),
    ).toEqual([
      "file failed to run: tests/routers/b.test.ts: Cannot find module",
    ]);
  });

  it("fails on a file that failed outside its tests, whose tests were skipped", () => {
    const hook = {
      testResults: [
        {
          name: `${root}/tests/routers/c.test.ts`,
          status: "failed",
          message: "",
          assertionResults: [
            { ancestorTitles: ["router"], title: "reads", status: "skipped" },
          ],
        },
        {
          name: `${root}/tests/routers/a.test.ts`,
          status: "failed",
          assertionResults: [
            { ancestorTitles: ["router"], title: "pins 300", status: "failed" },
          ],
        },
      ],
    };
    expect(check(hook)).toEqual([
      "file failed to run: tests/routers/c.test.ts: failed outside its tests (a hook, or an error after them)",
    ]);
  });

  it("fails on a file whose hook failed beside a failed test", () => {
    const r = report([["tests/routers/a.test.ts", "pins 300", "failed"]]);
    const { tests, brokenFiles } = outcomes(r, root, {
      [`${root}/tests/routers/a.test.ts`]: ["Hook timed out in 10000ms."],
    });
    expect(compare(known, tests, brokenFiles)).toEqual([
      "file failed to run: tests/routers/a.test.ts: Hook timed out in 10000ms. (outside its tests: a hook)",
    ]);
  });

  it("the reporter names each file's errors outside its tests, from any suite", () => {
    const suite = (...messages: string[]) => ({
      errors: () => messages.map((message) => ({ message })),
    });
    const testFile = (moduleId: string, own: string[], nested: string[]) => ({
      moduleId,
      ...suite(...own),
      children: { allSuites: () => [suite(), suite(...nested)] },
    });
    expect(
      suiteErrors([
        testFile("/repo/a.test.ts", [], ["afterAll failed"]),
        testFile("/repo/b.test.ts", [], []),
        testFile("/repo/c.test.ts", ["did not load"], []),
      ]),
    ).toEqual({
      "/repo/a.test.ts": ["afterAll failed"],
      "/repo/c.test.ts": ["did not load"],
    });
  });

  it("fails on an entry whose reason isn't stated", () => {
    expect(
      check(report([["tests/routers/a.test.ts", "pins 300", "failed"]]), {
        reasons: {},
        failures: known.failures,
      }),
    ).toEqual([
      'listed with no stated reason "decimal": tests/routers/a.test.ts > router > pins 300',
    ]);
  });
});
