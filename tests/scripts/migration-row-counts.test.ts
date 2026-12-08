/**
 * scripts/migration-row-counts.ts: the row-count changes test-migration.sh
 * allows come from the converters and the plain SQL of the tags the
 * database hasn't recorded, as each declares them, and from no other tag; the pending
 * tags and the conversion log lines each must leave come from the same.
 */
import { describe, it, expect, afterEach } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import {
  MIGRATION_CONVERTERS,
  tagConverters,
  type DataConverter,
} from "@/lib/db/migrate/migration-converters";
import { SQL_TAG_ROW_COUNTS } from "@/lib/db/migrate/sql-row-counts";
import {
  expectedConversions,
  pendingTags,
  rowCountAllowances,
} from "../../scripts/migration-row-counts";

const converter = (
  rowCounts: DataConverter["rowCounts"],
  runs: DataConverter["runs"] = "afterSql",
): DataConverter => ({
  tables: [],
  runs,
  rowCounts,
  convert: () => ({ updates: [], notes: [] }),
});

describe("rowCountAllowances", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A journal of `tags`, each file holding its own tag as SQL. */
  function journal(tags: string[]): string {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-row-counts-"));
    fs.mkdirSync(path.join(dir, "meta"));
    fs.writeFileSync(
      path.join(dir, "meta", "_journal.json"),
      JSON.stringify({ entries: tags.map((tag) => ({ tag })) }),
    );
    for (const tag of tags)
      fs.writeFileSync(path.join(dir, `${tag}.sql`), `-- ${tag}`);
    return dir;
  }
  const hash = (tag: string) =>
    createHash("sha256").update(`-- ${tag}`).digest("hex");

  it("lists the pending tags' declared tables, each once, sorted", () => {
    const folder = journal(["0001_a", "0002_b", "0003_c"]);
    const registry = {
      "0001_a": converter({ grows: ["applied_table"] }),
      "0002_b": [
        converter({
          grows: ["savings_monthly"],
          shrinks: ["budget_api_cache"],
        }),
        converter({ shrinks: ["budget_api_cache"] }),
      ],
      "0003_c": converter(undefined),
    };
    expect(
      rowCountAllowances(folder, new Set([hash("0001_a")]), registry),
    ).toEqual(["budget_api_cache|shrinks", "savings_monthly|grows"]);
  });

  it("allows nothing when every tag is recorded or declares nothing", () => {
    const folder = journal(["0001_a"]);
    const registry = { "0001_a": converter({ grows: ["t"] }) };
    const sql = { "0001_a": { grows: ["s"] } };
    expect(
      rowCountAllowances(folder, new Set([hash("0001_a")]), registry, sql),
    ).toEqual([]);
    expect(rowCountAllowances(folder, new Set(), {}, {})).toEqual([]);
  });

  it("adds a pending plain-SQL tag's declared tables to its converters'", () => {
    const folder = journal(["0001_a", "0002_b"]);
    const registry = { "0001_a": converter({ grows: ["t"] }) };
    const sql = {
      "0001_a": { grows: ["t"], shrinks: ["u"] },
      "0002_b": { grows: ["v"] },
    };
    expect(rowCountAllowances(folder, new Set(), registry, sql)).toEqual([
      "t|grows",
      "u|shrinks",
      "v|grows",
    ]);
  });

  it("each plain-SQL declaration names a tag in both journals that has no converter", () => {
    for (const tag of Object.keys(SQL_TAG_ROW_COUNTS)) {
      expect(tagConverters(tag, MIGRATION_CONVERTERS)).toEqual([]);
      for (const folder of ["drizzle", "drizzle-sqlite"])
        expect(pendingTags(folder, new Set())).toContain(tag);
    }
  });

  it("lists the pending tags, and the conversion lines each with converters logs", () => {
    const folder = journal(["0001_a", "0002_b", "0003_c", "0004_d"]);
    const registry = {
      "0001_a": converter(undefined),
      "0002_b": [converter(undefined, "beforeSql"), converter(undefined)],
      "0003_c": converter(undefined),
    };
    const recorded = new Set([hash("0001_a")]);
    expect(pendingTags(folder, recorded)).toEqual([
      "0002_b",
      "0003_c",
      "0004_d",
    ]);
    expect(expectedConversions(folder, recorded, registry)).toEqual([
      "0002_b|2",
      "0003_c|1",
    ]);
  });
});
