/**
 * An install at an older tag on PostgreSQL runs the migrator's schema step
 * alone, in a scratch folder whose journal is cut before a tag. It takes no
 * reference data: the shipped file is written for the newest tag's schema,
 * and the full run on the shipped journal reconciles it.
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { childFailure } from "../helpers/child-failure";
import { journalBefore } from "./journal-before";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const STEP = path.join(REPO, "tests", "db", "migrate-schema-step.ts");

/** The schema step as a child process in `dir`; returns its output. */
export function migrateSchema(dir: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith("VITEST")) delete env[key];
  const r = spawnSync(TSX, [STEP], {
    cwd: dir,
    env,
    encoding: "utf8",
    timeout: 180_000,
  });
  if (r.status !== 0) throw childFailure("migrate-schema-step.ts", r);
  return r.stdout;
}

/** The schema step in `dir` with its journal cut before `tag`; the journal
 *  is as it was again after. Returns the number of tags it recorded. */
export function installSchemaBefore(dir: string, tag: string): number {
  const file = path.join(dir, "drizzle", "meta", "_journal.json");
  const shipped = fs.readFileSync(file, "utf8");
  const cut = journalBefore(shipped, tag);
  fs.writeFileSync(file, cut);
  try {
    migrateSchema(dir);
  } finally {
    fs.writeFileSync(file, shipped);
  }
  return (JSON.parse(cut) as { entries: unknown[] }).entries.length;
}
