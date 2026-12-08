/**
 * `git commit --amend` runs the commit-msg hook with HEAD still the commit
 * being amended, so check-commit measures the staged tree against HEAD's
 * parent: the amended commit's own diff.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { amends, gitAbove } from "../../scripts/check-commit";

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const TSX = path.join(REPO, "node_modules/.bin/tsx");
const SCRIPT = path.join(REPO, "scripts/check-commit.ts");

const MOVE = `refactor(totals): other moves to its own file

Mechanical: move other into b.ts
`;
const TOTAL = "export function total(a: number) {\n  return a + 1;\n}\n";
const OTHER =
  "export function other(b: number) {\n  const c = b * 2;\n  return c + 3;\n}\n";

describe("check-commit on an amend, through the commit-msg hook", () => {
  let dir: string;
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" });
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const commit = (message: string, ...flags: string[]) => {
    write("msg.txt", message);
    git("commit", "-q", ...flags, "-F", "msg.txt");
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-check-amend-"));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.invalid");
    git("config", "user.name", "Test");
    write(
      "hooks/commit-msg",
      `#!/bin/sh\nexec "${TSX}" "${SCRIPT}" --strict --message-file "$1"\n`,
    );
    fs.chmodSync(path.join(dir, "hooks/commit-msg"), 0o755);
    write(".gitignore", "msg.txt\nhooks/\n");
    write("src/lib/a.ts", `${TOTAL}\n${OTHER}`);
    git("add", "-A");
    // The hook runs from the second commit: check-commit reads HEAD's history.
    commit("chore: start\n\nA base to move from.");
    git("config", "core.hooksPath", path.join(dir, "hooks"));
    write("src/lib/a.ts", TOTAL);
    write("src/lib/b.ts", OTHER);
    git("add", "-A");
    commit(MOVE);
  }, 60_000);
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("passes a trailer added by amending a proven move", () => {
    commit(`${MOVE}Reviewer: PASS (round 1)\n`, "--amend");
    expect(git("log", "-1", "--format=%(trailers:key=Reviewer)")).toMatch(
      /PASS/,
    );
    expect(git("show", "--stat", "--format=", "HEAD")).toMatch(/b\.ts/);
  }, 60_000);

  it("measures against HEAD's parent when run by hand with --amend", () => {
    write("msg.txt", `${MOVE}Reviewer: PASS (round 1)\n`);
    const run = (...flags: string[]) =>
      execFileSync(
        TSX,
        [SCRIPT, "--strict", "--message-file", "msg.txt", ...flags],
        { cwd: dir, stdio: "pipe" },
      );
    expect(() => run("--amend")).not.toThrow();
    expect(() => run()).toThrow(/Mechanical: is for a move/);
  }, 60_000);

  it("doesn't count the amended fix as a prior fix to its own function", () => {
    const fix = "fix(totals): the total adds two\n\nThe total was one short.\n";
    write("src/lib/a.ts", TOTAL.replace("a + 1", "a + 2"));
    git("add", "-A");
    commit(fix);
    write("src/lib/a.ts", TOTAL.replace("a + 1", "2 + a"));
    git("add", "-A");
    commit(`${fix}Reviewer: PASS (round 1)\n`, "--amend");
    expect(git("show", "--format=", "HEAD")).toMatch(/\+ {2}return 2 \+ a;/);
  }, 60_000);

  it("still refuses an amend whose own diff breaks a rule", () => {
    write("src/lib/b.ts", OTHER.replace("c + 3", "c + 4"));
    git("add", "-A");
    expect(() => commit(MOVE, "--amend")).toThrow(/Mechanical: is for a move/);
  }, 60_000);

  it("leaves a commit on top of HEAD measured against HEAD", () => {
    write("src/lib/c.ts", "export const three = 3;\n");
    git("add", "-A");
    expect(() => commit("feat(totals): a third value")).toThrow(/no body/);
  }, 60_000);
});

describe("amends", () => {
  it("reads --amend and its unambiguous prefixes, the last flag winning", () => {
    expect(amends(["git", "commit", "--amend", "-F", "m"])).toBe(true);
    expect(amends(["git", "ci", "--am", "--no-edit"])).toBe(true);
    expect(amends(["git", "commit", "--amend", "--no-amend"])).toBe(false);
    expect(amends(["git", "commit", "-m", "x"])).toBe(false);
    expect(amends(["git", "commit", "--", "--amend"])).toBe(false);
  });
});

describe("gitAbove", () => {
  const table: Record<number, { parent: number; args: string[] }> = {
    40: { parent: 30, args: ["node", "check-commit.ts"] },
    30: { parent: 20, args: ["sh", "-e", ".husky/commit-msg"] },
    20: { parent: 10, args: ["/usr/bin/git", "commit", "--amend"] },
    10: { parent: 1, args: ["bash"] },
  };
  const read = (pid: number) => table[pid];

  it("finds the nearest git process up the tree", () => {
    expect(gitAbove(40, read)).toEqual(["/usr/bin/git", "commit", "--amend"]);
  });

  it("finds none outside a git command or without a process table", () => {
    expect(gitAbove(10, read)).toBeUndefined();
    expect(gitAbove(40, () => undefined)).toBeUndefined();
  });
});
