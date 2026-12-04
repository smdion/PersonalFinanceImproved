/**
 * Regression test for updateCell's optimistic cache patch on
 * contribution-linked budget items.
 *
 * THE BUG. The optimistic patch only wrote `contribAmount` (the
 * selected-column-only field), never `contribAmounts` (the per-column
 * array). But getCatTotals/the "PC" badge both prefer `contribAmounts[col]`
 * over `contribAmount` when present — so for any item whose cache already
 * had a `contribAmounts` array, the optimistic edit was invisible: the
 * stale array value kept winning until the refetch landed.
 *
 * Also covers: the patch must skip entirely when this column's
 * `contribStatus` isn't "ok" (the server-side edit legitimately no-ops
 * whenever the linked account isn't fully resolvable for this column —
 * patching optimistically would show a value the refetch silently
 * reverts), and must clone rather than mutate the existing
 * `contribAmounts` array in place.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useBudgetItemMutations } from "@/components/budget/use-budget-item-mutations";
import type { MutableRefObject } from "react";
import type { ContributionResolutionStatus } from "@/lib/config/contribution-resolution-labels";
import {
  holdMutation,
  queryAnswer,
  resetTrpcMock,
  setQuery,
} from "../components/trpc-mock";

type RawItemLike = {
  id: number;
  contributionAccountId: number | null;
  contribStatus?: ContributionResolutionStatus[] | null;
  contribAmount?: number | null;
  contribAmounts?: number[] | null;
  amounts: number[];
};

const SUMMARY = "budget.computeActiveSummary";
/** The summary cache, as the hook's optimistic patch left it. */
const cached = () => queryAnswer(SUMMARY) as { rawItems: RawItemLike[] };
const cache = (data: { rawItems: RawItemLike[] }) => setQuery(SUMMARY, data);

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));

beforeEach(() => {
  resetTrpcMock();
  // The server call never settles: these tests read the optimistic patch.
  holdMutation("budget.updateItemAmount");
});

function setup() {
  const selectedColumnRef: MutableRefObject<number> = { current: 0 };
  return renderHook(() => useBudgetItemMutations({ selectedColumnRef }));
}

async function flush() {
  // optimisticUpdate awaits cancel(), then .then(proceed) — two microtask
  // hops before the cache write lands.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("useBudgetItemMutations — updateCell optimistic patch for linked items", () => {
  it("patches contribAmounts[col], not just contribAmount, for a linked complete item", async () => {
    cache({
      rawItems: [
        {
          id: 1,
          contributionAccountId: 5,
          contribStatus: ["ok", "ok"],
          contribAmount: 100,
          contribAmounts: [100, 100],
          amounts: [0, 0],
        },
      ],
    });
    const { result } = setup();

    await act(async () => {
      result.current.updateCell.mutate({ id: 1, colIndex: 1, amount: 250 });
      await flush();
    });

    const patched = cached().rawItems[0]!;
    expect(patched.contribAmount).toBe(250);
    expect(patched.contribAmounts).toEqual([100, 250]);
  });

  it("does not patch the item at all when this column's contribStatus isn't ok", async () => {
    const original: RawItemLike = {
      id: 2,
      contributionAccountId: 7,
      contribStatus: ["no_pay_period"],
      contribAmount: 50,
      contribAmounts: [50],
      amounts: [0],
    };
    cache({ rawItems: [original] });
    const { result } = setup();

    await act(async () => {
      result.current.updateCell.mutate({ id: 2, colIndex: 0, amount: 999 });
      await flush();
    });

    expect(cached().rawItems[0]).toBe(original);
  });

  it("clones contribAmounts rather than mutating the cached array in place", async () => {
    const originalContribAmounts = [10, 20];
    cache({
      rawItems: [
        {
          id: 3,
          contributionAccountId: 9,
          contribStatus: ["ok"],
          contribAmount: 10,
          contribAmounts: originalContribAmounts,
          amounts: [0, 0],
        },
      ],
    });
    const { result } = setup();

    await act(async () => {
      result.current.updateCell.mutate({ id: 3, colIndex: 0, amount: 77 });
      await flush();
    });

    expect(originalContribAmounts).toEqual([10, 20]);
  });
});
