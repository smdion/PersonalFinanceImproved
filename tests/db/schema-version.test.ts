/** A backup's schema version: the latest migration tag, the same whichever dialect's journal. */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it, vi } from "vitest";
import { readSchemaVersion } from "@/lib/db/backup/schema-version";

const tagsOf = (dir: string): string[] =>
  (
    JSON.parse(
      readFileSync(join(process.cwd(), dir, "meta", "_journal.json"), "utf-8"),
    ) as { entries: { tag: string }[] }
  ).entries.map((e) => e.tag);

describe("readSchemaVersion", () => {
  it("reads the last tag, which both dialects' journals share", () => {
    expect(tagsOf("drizzle-sqlite")).toEqual(tagsOf("drizzle"));
    expect(readSchemaVersion()).toBe(tagsOf("drizzle").at(-1));
  });

  it("throws, naming the journal, when it can't be read", () => {
    const cwd = vi.spyOn(process, "cwd").mockReturnValue("/nonexistent");
    try {
      expect(() => readSchemaVersion()).toThrow("_journal.json");
    } finally {
      cwd.mockRestore();
    }
  });
});
