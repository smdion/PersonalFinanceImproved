/**
 * A vitest reporter for check-router-postgres.ts: the errors each test
 * file had outside its tests (a failed hook, or the file itself), as JSON
 * keyed by file path, written to ROUTER_SUITE_ERRORS. The JSON report
 * leaves these out when the file also has a failed test.
 */
import * as fs from "node:fs";
import type { Reporter, TestModule } from "vitest/node";

type Suite = Pick<TestModule, "errors">;
type Module = Suite & {
  moduleId: string;
  children: { allSuites(): Iterable<Suite> };
};

/** Each file's errors outside its tests, by file path; files with none
 *  are left out. */
export function suiteErrors(
  modules: readonly Module[],
): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const file of modules) {
    const errors = [file, ...file.children.allSuites()]
      .flatMap((suite) => suite.errors())
      .map((error) => error.message);
    if (errors.length > 0) found[file.moduleId] = errors;
  }
  return found;
}

export default class RouterSuiteErrorsReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]) {
    const file = process.env.ROUTER_SUITE_ERRORS;
    if (file) fs.writeFileSync(file, JSON.stringify(suiteErrors(modules)));
  }
}
