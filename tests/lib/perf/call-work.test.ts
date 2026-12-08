/**
 * The speed logs: slow_call, page_render and mc_job carry paths, times and work counts, never a
 * call's input; counts stay with their own call inside a batch and add up to the scopes around it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { sql as sqlRaw } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import {
  notePoolJob,
  SLOW_INFO_MS,
  SLOW_WARN_MS,
  SQL_COUNTER,
  timeCall,
  timePageRender,
  withRequestWork,
} from "@/lib/perf/call-work";
import { measureWork } from "@/lib/perf/work-scope";
import { calculateProjection } from "@/lib/pure/engine";
import { makeInput } from "../../pure/fixtures/engine-arbitraries";

let lines: Record<string, unknown>[];

beforeEach(() => {
  lines = [];
  const capture = (text: string) => lines.push(JSON.parse(text));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const sql = (n: number) => {
  for (let i = 0; i < n; i++) SQL_COUNTER.logQuery();
};

/** A call that takes `ms` of fake time. */
function slowBy<T>(ms: number, value: T) {
  return async () => {
    vi.advanceTimersByTime(ms);
    return value;
  };
}

describe("slow_call", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));

  it("is not logged under the info threshold", async () => {
    await timeCall("a.fast", "query", slowBy(SLOW_INFO_MS - 1, 1));
    expect(lines).toEqual([]);
  });

  it("logs path, type, time and counts at info, and at warn past the warn threshold", async () => {
    await timeCall("a.slow", "query", async () => {
      sql(3);
      return slowBy(SLOW_INFO_MS, { secret: "input-like" })();
    });
    await timeCall("a.slower", "mutation", slowBy(SLOW_WARN_MS, 1));
    expect(lines.map((l) => [l.event, l.level, l.path, l.type])).toEqual([
      ["slow_call", "info", "a.slow", "query"],
      ["slow_call", "warn", "a.slower", "mutation"],
    ]);
    expect(lines[0]).toMatchObject({ ms: SLOW_INFO_MS, sqlStatements: 3 });
    expect(JSON.stringify(lines)).not.toContain("input-like");
  });

  it("logs the HTTP batch size the call ran in", async () => {
    const request = new Request("http://x/api/trpc/a.one,a.two,a.three");
    await withRequestWork(request, () =>
      timeCall("a.one", "query", slowBy(SLOW_INFO_MS, 1)),
    );
    expect(lines[0]).toMatchObject({ path: "a.one", batchSize: 3 });
  });
});

describe("work counts", () => {
  it("keep each concurrent call's own statements and engine runs, summed by the scope around them", async () => {
    const input = makeInput();
    const outer = await measureWork(async () => {
      const calls = await Promise.all([
        measureWork(async () => {
          sql(1);
          await Promise.resolve();
          sql(1);
        }),
        measureWork(async () => {
          await Promise.resolve();
          calculateProjection(input);
          sql(5);
        }),
      ]);
      return calls.map((c) => c.counts);
    });
    expect(outer.result).toEqual([
      expect.objectContaining({ sqlStatements: 2, engineRuns: 0 }),
      expect.objectContaining({ sqlStatements: 5, engineRuns: 1 }),
    ]);
    expect(outer.counts).toMatchObject({ sqlStatements: 7, engineRuns: 1 });
  });

  it("count each statement a drizzle database with the counter sends", async () => {
    const sqlite = new Database(":memory:");
    const db = drizzle(sqlite, { logger: SQL_COUNTER });
    const { counts } = await measureWork(async () => {
      db.run(sqlRaw`create table t (n integer)`);
      db.all(sqlRaw`select * from t`);
    });
    sqlite.close();
    expect(counts.sqlStatements).toBe(2);
  });

  it("count nothing outside a scope", () => {
    expect(() => sql(1)).not.toThrow();
  });
});

describe("page_render", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));

  it("names the procedures the prefetch ran and its totals", async () => {
    await timePageRender("page.prefetch", async () => {
      await Promise.all([
        timeCall("a.one", "query", async () => sql(2)),
        timeCall("a.two", "query", async () => sql(1)),
      ]);
      vi.advanceTimersByTime(SLOW_INFO_MS);
    });
    expect(lines).toEqual([
      expect.objectContaining({
        event: "page_render",
        part: "page.prefetch",
        calls: ["a.one", "a.two"],
        sqlStatements: 3,
      }),
    ]);
  });
});

describe("mc_job", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));

  it("splits a job's time into queue wait and run time, and counts both", async () => {
    const { counts } = await measureWork(async () => {
      const queuedAt = performance.now();
      vi.advanceTimersByTime(700);
      notePoolJob(queuedAt, 500, 1000);
    });
    expect(lines).toEqual([
      expect.objectContaining({
        event: "mc_job",
        queueMs: 200,
        runMs: 500,
        trials: 1000,
      }),
    ]);
    expect(counts).toMatchObject({ poolQueueMs: 200, poolRunMs: 500 });
  });
});
