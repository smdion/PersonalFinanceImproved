/**
 * The error a test throws when a child process (`tsx db-migrate.ts`) fails.
 * Vitest reads every `at file:line` line of an error's text, and a file it
 * reads that holds a `//# sourceMappingURL=data:` template (tsx's own
 * `dist/register-*.cjs`) crashes the run instead of showing the failure. So
 * the child's stack frames stay out of the message; its error text stays in.
 */
const FRAME_LINE = /^[ \t]*at[ \t].*$\n?/gm;

export function childFailure(
  label: string,
  result: { status: number | null; stderr: string; stdout: string },
): Error {
  const output = `${result.stderr}\n${result.stdout}`.replace(FRAME_LINE, "");
  return new Error(`${label} exited ${result.status}:\n${output}`);
}
