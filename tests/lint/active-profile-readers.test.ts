/**
 * The browser reads each active-profile setting only through its hook
 * (useActiveContributionProfile, useActiveSalaryProfile, useActiveRetirementProfile), which reads
 * a saved id that names no profile as the server does. Reading a key directly would treat a gone
 * id as a real profile. The keys are matched by constant and by value.
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../..");
const CLIENT_DIRS = ["src/components", "src/app", "src/lib"];
const SKIPPED = ["src/lib/db/"];
const DEFINED = "src/lib/constants/settings-keys.ts";

/** Each key, by constant and by value, and the files allowed to read it. */
const KEYS = [
  {
    key: /\bSK_ACTIVE_CONTRIB_PROFILE_ID\b|\bactive_contrib_profile_id\b/,
    readers: ["src/lib/hooks/use-active-contrib-profile.ts"],
  },
  {
    key: /\bSK_ACTIVE_SALARY_PROFILE_ID\b|\bactive_salary_profile_id\b/,
    readers: ["src/lib/hooks/use-active-salary-profile.ts"],
  },
  {
    key: /\bSK_ACTIVE_RETIREMENT_PROFILE_ID\b|\bactive_retirement_profile_id\b/,
    readers: [
      "src/lib/hooks/use-active-retirement-profile.ts",
      "src/lib/pure/household/retirement-profile.ts",
    ],
  },
];

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (/\.tsx?$/.test(e.name)) yield full;
  }
}

const files = CLIENT_DIRS.flatMap((dir) => [...walk(path.join(ROOT, dir))])
  .map((file) => path.relative(ROOT, file))
  .filter(
    (file) => file !== DEFINED && !SKIPPED.some((s) => file.startsWith(s)),
  );

describe("the active-profile settings", () => {
  it.each(KEYS)(
    "are read in the browser only through their hook ($readers)",
    ({ key, readers }) => {
      const found = files.filter((file) =>
        key.test(fs.readFileSync(path.join(ROOT, file), "utf8")),
      );
      expect(found.sort()).toEqual(readers);
    },
  );
});
