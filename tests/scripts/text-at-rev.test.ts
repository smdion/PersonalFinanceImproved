import { describe, expect, it } from "vitest";
import { gitIn } from "../../scripts/check-commit";
import { textAtRev } from "../../scripts/text-at-rev";

const git = gitIn();
const named = "projection.computeRothConversionWhatIf[explicit].json";

describe("textAtRev", () => {
  it("reads a stored file at a rev, brackets in its name included", () => {
    const stored = `tests/baseline/__baseline__/e2e-b/${named}`;
    expect(JSON.parse(textAtRev(git, "HEAD", stored) ?? "null")).toBeTypeOf(
      "object",
    );
  });

  it("reads a file the rev lacks as null, brackets in its name included", () => {
    expect(
      textAtRev(
        git,
        "HEAD",
        `tests/baseline/__baseline__/no-such-household/${named}`,
      ),
    ).toBeNull();
    expect(textAtRev(git, "HEAD", "no-such-dir/no-such-file.json")).toBeNull();
  });
});
