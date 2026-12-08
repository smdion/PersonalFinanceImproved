/**
 * A file's text as a git rev holds it, for the scripts that compare a rev with another.
 */
import type { Git } from "./check-commit";

/** A file's text at `rev`, or null when the rev has no such file. `cat-file`, not `show`:
 *  `show` reads a missing `rev:path` with brackets as a pathspec and prints nothing. */
export function textAtRev(git: Git, rev: string, file: string): string | null {
  try {
    return git("cat-file", "blob", `${rev}:${file}`);
  } catch {
    return null;
  }
}
