/** The `Perf-raise:` trailer: its format, and what a range of commits lets the paired engine-CPU gate pass. */
import { describe, expect, it } from "vitest";
import {
  perfRaiseProblems,
  readPerfRaise,
} from "../../../scripts/perf/perf-raise";
import {
  pairedVerdict,
  raiseInRange,
  type Measured,
} from "../../../scripts/perf/engine-cpu";
import { checkCommit, parseMessage } from "../../../scripts/check-commit";

describe("readPerfRaise", () => {
  it("reads an item, a percent and a reason", () => {
    expect(readPerfRaise("SM5 +25%, the draw now walks every year")).toEqual({
      item: "SM5",
      percent: 25,
      reason: "the draw now walks every year",
    });
  });

  it("refuses a missing item, percent sign, comma or reason", () => {
    for (const bad of [
      "+25%, no item",
      "SM5 +25, no percent sign",
      "SM5 25%, no plus",
      "SM5 +25% no comma",
      "SM5 +25%,",
      "sm 5 +25%, spaced item",
      "walk +25%, an item needs a digit",
    ])
      expect(readPerfRaise(bad), bad).toBeUndefined();
  });
});

describe("perfRaiseProblems", () => {
  it("accepts none or one well-formed trailer", () => {
    expect(perfRaiseProblems([])).toEqual([]);
    expect(perfRaiseProblems(["SM5 +25%, why"])).toEqual([]);
  });

  it("names a malformed trailer and a second one", () => {
    expect(perfRaiseProblems(["SM5 +25 why"])[0]).toContain(
      "Perf-raise: <item> +N%, <reason>",
    );
    expect(perfRaiseProblems(["SM5 +25%, why", "SM6 +5%, why"])[0]).toContain(
      "one",
    );
  });
});

const message = (...trailers: string[]) =>
  ["feat(engine): walk it", "", "Why.", ...trailers].join("\n");

describe("raiseInRange", () => {
  it("is undefined for a range without a trailer", () => {
    expect(raiseInRange([message(), message()])).toBeUndefined();
  });

  it("takes the largest N in the range and names its item", () => {
    expect(
      raiseInRange([
        message("Perf-raise: SM5 +12%, a"),
        message("Perf-raise: SM6 +30%, b"),
        message("Perf-raise: SM7 +20%, c"),
      ]),
    ).toMatchObject({ item: "SM6", percent: 30 });
  });

  it("skips a malformed trailer; check-commit reports it", () => {
    expect(raiseInRange([message("Perf-raise: SM5 +30 nope")])).toBeUndefined();
  });
});

describe("the paired gate with a Perf-raise", () => {
  const run = (a: number): Measured => ({ "e2e-d": { cpuMs: a, trials: 200 } });
  const rounds = (f: number) =>
    [0, 1, 2, 3, 4].map(() => ({ base: run(1000), head: run(1000 * f) }));
  const raise = { item: "SM5", percent: 25, reason: "the draw walks more" };

  it("still fails +10% over without a trailer", () => {
    expect(pairedVerdict(rounds(1.11)).ok).toBe(false);
  });

  it("passes a slowdown up to the trailer's N and prints the trailer", () => {
    const verdict = pairedVerdict(rounds(1.2), raise);
    expect(verdict.ok).toBe(true);
    expect(verdict.lines.join("\n")).toContain("Perf-raise: SM5 +25%");
  });

  it("fails a slowdown over the trailer's N", () => {
    expect(pairedVerdict(rounds(1.3), raise).ok).toBe(false);
  });

  it("does not mention a trailer a within-limit run never needed", () => {
    expect(pairedVerdict(rounds(1.05), raise).lines.join("\n")).not.toContain(
      "Perf-raise",
    );
  });
});

describe("check-commit", () => {
  const rules = (raw: string) =>
    checkCommit({
      message: parseMessage(raw),
      files: [{ file: "src/lib/pure/a.ts", added: 10, deleted: 2 }],
      spots: [],
      priorFixes: new Map(),
    }).map((w) => w.rule);

  it("accepts one well-formed Perf-raise and flags a bad or repeated one", () => {
    expect(rules(message("Perf-raise: SM5 +25%, why"))).toEqual([]);
    expect(rules(message("Perf-raise: SM5 +25 why"))).toEqual(["perf-raise"]);
    expect(
      rules(message("Perf-raise: SM5 +25%, a", "Perf-raise: SM6 +5%, b")),
    ).toEqual(["perf-raise"]);
  });
});
