/**
 * scripts/check-unsent-inputs.ts fails on a query input no page sends, and on
 * a baseline call with an input no page sends. Checked on invented sources,
 * then on the real tree.
 */
import { describe, it, expect } from "vitest";
import {
  baselineInputPaths,
  queryCalls,
  treeProblems,
  unsentInputs,
} from "../../scripts/check-unsent-inputs";

const QUERIES = new Set(["assets.listPropertyTaxes", "budget.computeSummary"]);

describe("queryCalls", () => {
  it("reads each call's path and whether it sends an input", () => {
    const text = [
      "const a = trpc.assets.listPropertyTaxes.useQuery();",
      "const b = trpc.budget.computeSummary.useQuery({ selectedColumn: 0 });",
      "await helpers.budget.computeSummary.prefetch(undefined);",
      "utils.assets.listPropertyTaxes.invalidate({ loanId: 1 });",
      "trpc.people.list.useQuery({ id: 1 });",
    ].join("\n");
    expect(
      queryCalls("page.tsx", text, QUERIES).map((c) => [c.path, c.sendsInput]),
    ).toEqual([
      ["assets.listPropertyTaxes", false],
      ["budget.computeSummary", true],
      ["budget.computeSummary", false],
    ]);
  });
});

describe("baselineInputPaths", () => {
  it("lists the calls with an input other than none", () => {
    const text = [
      "export const PROCEDURES = [",
      '  { path: "assets.listPropertyTaxes", input: loan((loanId) => ({ loanId })) },',
      '  { path: "budget.computeSummary", input: none },',
      '  { path: "people.list" },',
      "];",
    ].join("\n");
    expect([...baselineInputPaths(text)]).toEqual(["assets.listPropertyTaxes"]);
  });
});

describe("unsentInputs", () => {
  const call = (path: string, sendsInput: boolean) => ({
    path,
    sendsInput,
    where: "page.tsx:1",
  });

  it("flags a query whose input no page sends, as the property tax list's loan was", () => {
    const flagged = unsentInputs(
      new Map([["assets.listPropertyTaxes", true]]),
      [call("assets.listPropertyTaxes", false)],
      new Set(),
    );
    expect([...flagged.keys()]).toEqual(["assets.listPropertyTaxes"]);
  });

  it("flags a baseline call with an input no page sends", () => {
    const flagged = unsentInputs(
      new Map([["budget.computeSummary", false]]),
      [call("budget.computeSummary", false)],
      new Set(["budget.computeSummary"]),
    );
    expect(flagged.get("budget.computeSummary")).toMatch(/record the call/);
  });

  it("passes a query one page call sends an input to", () => {
    const flagged = unsentInputs(
      new Map([["assets.listPropertyTaxes", true]]),
      [
        call("assets.listPropertyTaxes", false),
        call("assets.listPropertyTaxes", true),
      ],
      new Set(["assets.listPropertyTaxes"]),
    );
    expect(flagged.size).toBe(0);
  });
});

describe("the real tree", () => {
  it("has no query input that no page sends, beyond the known ones", () => {
    expect(treeProblems()).toEqual([]);
  });
});
