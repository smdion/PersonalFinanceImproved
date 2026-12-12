/**
 * useOptimisticMutation over a real TanStack Query mutation: the edit shows at
 * once, a refused save puts back the value from before that edit, and when
 * quick edits overlap a refused save never hides a later one that succeeded.
 * The server's answers are driven by the test; `view.shown` is the cache the
 * optimistic update writes.
 */
import { createElement, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
} from "@tanstack/react-query";
import { useOptimisticMutation } from "@/lib/hooks/use-optimistic-mutation";
import { toast } from "@/lib/hooks/use-toast";

vi.mock("@/lib/hooks/use-toast", () => ({
  toast: { error: vi.fn(), undo: vi.fn() },
}));

type Edit = { value: string };
type Answer = { resolve: () => void; reject: (error: Error) => void };

function setup({
  updateFirst,
  undoFn,
}: { updateFirst?: Promise<void>; undoFn?: (input: Edit) => void } = {}) {
  const server: Answer[] = [];
  const view = { shown: "stored" };
  const rollback = vi.fn((previous: string) => {
    view.shown = previous;
  });
  const onSettled = vi.fn();
  const optimisticUpdate = (input: Edit) => {
    const previous = view.shown;
    view.shown = input.value;
    return previous;
  };
  const client = new QueryClient();
  const { result } = renderHook(
    () =>
      useOptimisticMutation(
        useMutation({
          mutationFn: (_input: Edit) =>
            new Promise<void>((resolve, reject) =>
              server.push({ resolve, reject }),
            ),
        }),
        {
          optimisticUpdate: updateFirst
            ? async (input: Edit) => {
                await updateFirst;
                return optimisticUpdate(input);
              }
            : optimisticUpdate,
          rollback,
          onSettled,
          undo: undoFn ? { label: "Changed", undoFn } : undefined,
        },
      ),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    },
  );
  const edit = async (value: string) => {
    const sent = server.length;
    act(() => result.current.mutate({ value }));
    await waitFor(() => expect(server).toHaveLength(sent + 1));
  };
  const settled = onSettled.mock.calls;
  const answer = async (index: number, error?: Error) => {
    const before = settled.length;
    act(() =>
      error ? server[index]!.reject(error) : server[index]!.resolve(),
    );
    await waitFor(() => expect(settled).toHaveLength(before + 1));
  };
  return { view, rollback, onSettled, edit, answer, server };
}

const refused = new Error("Must be from -10% to 20%");

describe("useOptimisticMutation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the edit at once and keeps it when the save succeeds", async () => {
    const s = setup();
    await s.edit("A");
    expect(s.view.shown).toBe("A");
    await s.answer(0);
    expect(s.view.shown).toBe("A");
    expect(s.rollback).not.toHaveBeenCalled();
  });

  it("a single refused edit shows the value from before it", async () => {
    const s = setup();
    await s.edit("A");
    await s.answer(0, refused);
    expect(s.view.shown).toBe("stored");
    expect(s.onSettled).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the first is refused before", [0, 1]],
    ["the second succeeds before", [1, 0]],
  ])(
    "two quick edits, the first refused, the second saved (%s): shows the second",
    async (_label, order) => {
      const s = setup();
      await s.edit("A");
      await s.edit("B");
      for (const index of order)
        await s.answer(index, index ? undefined : refused);
      expect(s.view.shown).toBe("B");
      expect(s.onSettled).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ["in order", [0, 1]],
    ["the second first", [1, 0]],
  ])(
    "two quick edits, both refused (%s): shows the value from before the first",
    async (_label, order) => {
      const s = setup();
      await s.edit("A");
      await s.edit("B");
      for (const index of order) await s.answer(index, refused);
      expect(s.view.shown).toBe("stored");
      expect(s.onSettled).toHaveBeenCalledTimes(2);
    },
  );

  it("sends the save only once an async optimistic update has finished", async () => {
    let finish!: () => void;
    const s = setup({ updateFirst: new Promise((r) => (finish = r)) });
    act(() => {
      void s.edit("A");
    });
    expect(s.server).toHaveLength(0);
    await act(async () => finish());
    await waitFor(() => expect(s.server).toHaveLength(1));
    expect(s.view.shown).toBe("A");
  });

  it("offers Undo after a successful save", async () => {
    const undoFn = vi.fn();
    const s = setup({ undoFn });
    await s.edit("A");
    await s.answer(0);
    expect(toast.undo).toHaveBeenCalledWith(
      "Changed",
      expect.any(Function),
      5000,
    );
    vi.mocked(toast.undo).mock.calls[0]![1]();
    expect(undoFn).toHaveBeenCalledWith({ value: "A" });
  });
});
