/** The page timer refuses any database but a throwaway copy or a test database. */
import { describe, expect, it } from "vitest";
import { assertTimerDatabase } from "../../../scripts/perf/database-guard";

const pg = (name: string) => ({
  DATABASE_URL: `postgresql://user:secret@localhost:5432/${name}`,
});

describe("assertTimerDatabase", () => {
  it.each([
    ["a realdata copy", pg("ledgr_realdata_perf")],
    ["the runner's test database", pg("ledgr_test")],
    ["a test database", pg("ledgr_test_perf")],
    ["a test SQLite file", { SQLITE_PATH: "/tmp/ledgr_test-perf.db" }],
  ])("accepts %s", (_what, env) => {
    expect(() => assertTimerDatabase(env)).not.toThrow();
  });

  it.each([
    ["the live database", pg("ledgr")],
    ["the dev database", pg("dev_ledgr")],
    ["a name that only contains the prefix", pg("x_ledgr_test")],
    ["the default SQLite file", {}],
    ["another SQLite file", { SQLITE_PATH: "data/ledgr.db" }],
  ])("refuses %s", (_what, env) => {
    expect(() => assertTimerDatabase(env)).toThrow(/refusing/);
  });
});
