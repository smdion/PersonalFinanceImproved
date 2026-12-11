/**
 * A Milestones visit records first-reached dates only when the page
 * shows a reached milestone the record lacks (or there is no record yet).
 * Every recordReached call is a mutation, and a successful mutation clears
 * the server's caches, so a visit with nothing new must not send one.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useFirstReached } from "@/app/(dashboard)/milestones/use-first-reached";
import {
  mutationCalls,
  resetTrpcMock,
  setMutationResult,
  setQuery,
  setQueryState,
} from "../components/trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));

const RECORD = "milestones.recordReached";
const GET = "milestones.getFirstReached";

type Shown = { id: string; status: "reached" | "behind" };
const reached = (id: string): Shown => ({ id, status: "reached" });
const behind = (id: string): Shown => ({ id, status: "behind" });

function visit(results: Shown[]) {
  return renderHook((shown: Shown[]) => useFirstReached(shown), {
    initialProps: results,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetTrpcMock();
  // The server merged nothing new.
  setMutationResult(RECORD, () => null);
});

describe("useFirstReached", () => {
  it("sends nothing when every reached milestone is already recorded", () => {
    setQuery(GET, {
      since: "2025-01-01",
      reached: { efund: "2025-03-04", match: "2024" },
    });
    const shown = [reached("efund"), reached("match"), behind("fi")];
    const { rerender } = visit(shown);
    rerender([...shown]);
    expect(mutationCalls(RECORD)).toHaveLength(0);
  });

  it("sends nothing while the record or the results are still loading", () => {
    setQueryState(GET, { isLoading: true, isPending: true });
    const { rerender } = visit([reached("efund")]);
    expect(mutationCalls(RECORD)).toHaveLength(0);
    // Loaded record, results not in yet: nothing to compare.
    setQueryState(GET, {});
    setQuery(GET, { since: "2025-01-01", reached: {} });
    rerender([]);
    expect(mutationCalls(RECORD)).toHaveLength(0);
  });

  it("records once when a reached milestone is new", () => {
    setQuery(GET, { since: "2025-01-01", reached: { efund: "2025-03-04" } });
    const shown = [reached("efund"), reached("match")];
    const { rerender } = visit(shown);
    rerender([...shown]);
    expect(mutationCalls(RECORD)).toHaveLength(1);
  });

  it("records once when nothing has been recorded yet, so recording begins", () => {
    setQuery(GET, null);
    const { rerender } = visit([]);
    rerender([reached("efund")]);
    expect(mutationCalls(RECORD)).toHaveLength(1);
  });
});
