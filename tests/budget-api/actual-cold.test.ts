import { describe, it, expect } from "vitest";
import { isClearlyCold } from "@/lib/budget-api/actual-cold";
import { BudgetApiError, classifyResponse } from "@/lib/budget-api/errors";

/** A wrapper answer as the client sees it: its status and kept body. */
function answer(status: number, error: string): BudgetApiError {
  const e = classifyResponse(new Response(null, { status }));
  e.keepResponseText(JSON.stringify({ error }));
  return e;
}

describe("isClearlyCold: the wrapper's answers that say it had no budget loaded", () => {
  it.each([
    [404, "No budget file is open"],
    [500, "Error accessing Actual Server, check Actual Server password"],
  ])("%i %s is cold", (status, error) => {
    expect(isClearlyCold(answer(status, error))).toBe(true);
  });

  it.each([
    // The cold race and a real rejection both answer this one.
    [
      500,
      "Unknown error while interacting with Actual Api. See server logs for more information",
    ],
    [404, "Not found"],
    [500, "No budget file is open"],
    [404, "Error accessing Actual Server"],
  ])("%i %s is not", (status, error) => {
    expect(isClearlyCold(answer(status, error))).toBe(false);
  });

  it("an error with no body, or not from a service, is not", () => {
    expect(isClearlyCold(new BudgetApiError("x", "server", 500))).toBe(false);
    expect(isClearlyCold(new Error("No budget file is open"))).toBe(false);
  });
});
