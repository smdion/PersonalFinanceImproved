/**
 * The budget page's push and pull previews: a click opens the modal while
 * the server's plan loads, and the modal shows that plan once it arrives,
 * never an empty list taken before it did. A closed modal stays closed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const { toastError, fetchPlan, utils } = vi.hoisted(() => {
  const fetchPlan = vi.fn();
  return {
    toastError: vi.fn(),
    fetchPlan,
    // One stable object, as trpc.useUtils() is in the app.
    utils: { budget: { computeSyncPlan: { fetch: fetchPlan } } },
  };
});

vi.mock("@/lib/trpc", () => ({ trpc: { useUtils: () => utils } }));
vi.mock("@/lib/hooks/use-toast", () => ({
  toast: { success: vi.fn(), error: toastError, info: vi.fn(), undo: vi.fn() },
}));

import {
  syncPreviewItems,
  useBudgetSyncPreview,
} from "@/app/(dashboard)/budget/use-budget-sync-preview";

const PLAN = {
  service: "ynab",
  columnLabel: "Full",
  staleLink: false,
  direction: "push",
  entries: [{ name: "Car", current: 250, amount: 300, skip: null }],
} as const;

/** The plan's fetch answers with a promise the test settles. */
function heldPlan() {
  let settle!: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
  fetchPlan.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        settle = { resolve, reject };
      }),
  );
  return () => settle;
}

beforeEach(() => {
  fetchPlan.mockReset();
  toastError.mockReset();
});

describe("useBudgetSyncPreview", () => {
  it.each(["push", "pull"] as const)(
    "a %s click opens the modal loading, then shows the plan, fetched fresh",
    async (direction) => {
      const settle = heldPlan();
      const { result } = renderHook(() => useBudgetSyncPreview());
      act(() => result.current.show(direction));
      expect(result.current.open).toEqual({ direction, plan: null });
      await act(async () => settle().resolve(PLAN));
      expect(result.current.open).toEqual({ direction, plan: PLAN });
      expect(fetchPlan.mock.calls).toEqual([[{ direction }, { staleTime: 0 }]]);
    },
  );

  it("a plan that arrives after the modal closed doesn't reopen it", async () => {
    const settle = heldPlan();
    const { result } = renderHook(() => useBudgetSyncPreview());
    act(() => result.current.show("push"));
    act(() => result.current.close());
    await act(async () => settle().resolve(PLAN));
    expect(result.current.open).toBeNull();
  });

  it("a plan that fails closes the modal and says why", async () => {
    const settle = heldPlan();
    const { result } = renderHook(() => useBudgetSyncPreview());
    act(() => result.current.show("pull"));
    await act(async () =>
      settle().reject({
        message: "x",
        data: { code: "INTERNAL_SERVER_ERROR" },
      }),
    );
    expect(result.current.open).toBeNull();
    expect(toastError).toHaveBeenCalledTimes(1);
  });
});

describe("syncPreviewItems", () => {
  const at = {
    service: "ynab",
    columnLabel: "Full",
    staleLink: false,
  } as const;
  const field = "Goal Target";

  it("shows a push's amounts, names a skip, and a goal the app has none for as missing", () => {
    expect(
      syncPreviewItems({
        ...at,
        direction: "push",
        entries: [
          { name: "Car", current: 250, amount: 300, skip: null },
          { name: "New", current: null, amount: 40, skip: null },
          { name: "Gym", current: 10, amount: null, skip: "missing" },
        ],
      }),
    ).toEqual([
      { name: "Car", field, currentYnab: 250, newValue: 300 },
      {
        name: "New",
        field,
        currentYnab: 0,
        newValue: 40,
        currentReason: "missing",
      },
      {
        name: "Gym",
        field,
        currentYnab: 10,
        newValue: 0,
        skipReason: "missing",
      },
    ]);
  });

  it("shows a pull's goal targets, names a saved amount it can't read and an item it leaves out", () => {
    expect(
      syncPreviewItems({
        ...at,
        direction: "pull",
        entries: [
          {
            name: "Car",
            goalTarget: 250,
            current: { amount: 300, reason: null },
          },
          {
            name: "Bus",
            goalTarget: 40,
            current: { amount: null, reason: "unreadable" },
          },
          { name: "Gym", goalTarget: 80, current: null },
        ],
      }),
    ).toEqual([
      { name: "Car", field, currentYnab: 300, newValue: 250 },
      {
        name: "Bus",
        field,
        currentYnab: 0,
        newValue: 40,
        currentReason: "unreadable",
      },
      {
        name: "Gym",
        field,
        currentYnab: 0,
        newValue: 80,
        skipReason: "missing",
      },
    ]);
  });
});
