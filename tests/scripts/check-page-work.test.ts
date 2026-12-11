/** The page work ratchet: exact counts, a rise fails, a fall waits for `--update`. */
import { describe, expect, it } from "vitest";
import { countsOf, judge } from "../../scripts/check-page-work";

const pass = (sql: number, engine: number, shellSql: number) => ({
  sqlStatements: sql,
  engineRuns: engine,
  calls: [
    {
      path: "shell:settings.appSettings.list",
      sqlStatements: shellSql,
      engineRuns: 0,
    },
    { path: "netWorth.computeSummary", sqlStatements: sql, engineRuns: engine },
  ],
});

describe("countsOf", () => {
  it("records each page's pass counts and the shell's once", () => {
    const counts = countsOf({
      report: {
        "/": { cold: pass(10, 2, 3), warm: pass(4, 1, 3) },
        "/networth": { cold: pass(7, 0, 3), warm: pass(2, 0, 1) },
      },
    });
    expect(counts).toEqual({
      "shell cold sql": 3,
      "shell cold engine": 0,
      "/ cold sql": 10,
      "/ cold engine": 2,
      "/networth cold sql": 7,
      "/networth cold engine": 0,
      "shell warm sql": 3,
      "shell warm engine": 0,
      "/ warm sql": 4,
      "/ warm engine": 1,
      "/networth warm sql": 2,
      "/networth warm engine": 0,
    });
  });
});

describe("judge", () => {
  const recorded = { "/ cold sql": 10, "/ cold engine": 2 };

  it("passes the recorded counts", () => {
    expect(judge(recorded, { ...recorded }).ok).toBe(true);
  });

  it("fails one more statement, with nothing to update", () => {
    const verdict = judge(recorded, { ...recorded, "/ cold sql": 11 });
    expect(verdict.ok).toBe(false);
    expect(verdict.update).toBeUndefined();
    expect(verdict.messages[0]).toContain("/ cold sql: 11, 10 recorded");
  });

  it("fails one more engine run even when statements fell", () => {
    const verdict = judge(recorded, { "/ cold sql": 3, "/ cold engine": 3 });
    expect(verdict.ok).toBe(false);
    expect(verdict.update).toBeUndefined();
  });

  it("asks for --update on a fall", () => {
    const measured = { ...recorded, "/ cold sql": 9 };
    const verdict = judge(recorded, measured);
    expect(verdict.ok).toBe(false);
    expect(verdict.update).toEqual(measured);
  });

  it("asks for --update on a new page or a gone one, never calling it a rise", () => {
    const added = judge(recorded, { ...recorded, "/tools cold sql": 50 });
    expect(added.update).toBeDefined();
    const gone = judge(recorded, { "/ cold sql": 10 });
    expect(gone.update).toEqual({ "/ cold sql": 10 });
  });
});
