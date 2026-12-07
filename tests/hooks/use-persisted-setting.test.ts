/**
 * usePersistedSetting's pendingWrite guard: a per-write generation counter
 * must ensure an OLDER write settling late doesn't clear the guard while a
 * NEWER write is still pending, which would let a stale DB-echoed value
 * briefly clobber the user's latest input.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePersistedSetting } from "@/lib/hooks/use-persisted-setting";
import { toast } from "@/lib/hooks/use-toast";
import { oneOf } from "@/lib/hooks/browser-storage";

import {
  holdMutation,
  mutationCallOptions,
  mutationCalls,
  resetTrpcMock,
  setQuery,
  settleMutation,
  utilsCalls,
} from "../components/trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));

const UPSERT = "settings.appSettings.upsert";
const list = (rows: { key: string; value: unknown }[] | undefined) =>
  setQuery("settings.appSettings.list", rows);

vi.mock("@/lib/hooks/use-toast", () => ({
  toast: { error: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetTrpcMock();
  // Writes settle only when a test says so.
  holdMutation(UPSERT);
  list(undefined);
});

describe("usePersistedSetting", () => {
  it("a key the loaded DB doesn't have reads as the default, not a stale local value", () => {
    localStorage.setItem("setting:my_key", JSON.stringify("stale"));
    list([{ key: "other", value: 1 }]);
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default"),
    );
    expect(result.current[0]).toBe("default");
    expect(result.current[2]).toBe(true);
  });

  it("a local seed its `fits` refuses (a newer Ledgr's value) seeds nothing", () => {
    localStorage.setItem("setting:my_key", JSON.stringify("newer"));
    const fits = oneOf(["default", "other"] as const);
    const { result } = renderHook(() =>
      usePersistedSetting<"default" | "other">("my_key", "default", { fits }),
    );
    expect(result.current[0]).toBe("default");
    expect(result.current[2]).toBe(false);
    const unchecked = renderHook(() =>
      usePersistedSetting<string>("my_key", "default"),
    );
    expect(unchecked.result.current[0]).toBe("newer");
  });

  it("returns the DB value in the same render it loads, and says it's loaded", () => {
    // A query input built from this setting must not fire once with the
    // default first ($0 contributions, the wrong profile).
    const seen: [string, boolean][] = [];
    const { rerender } = renderHook(() => {
      const [value, , loaded] = usePersistedSetting<string>(
        "my_key",
        "default",
      );
      seen.push([value, loaded]);
      return value;
    });
    expect(seen.at(-1)).toEqual(["default", false]);
    list([{ key: "my_key", value: "from-db" }]);
    const before = seen.length;
    rerender();
    // The first render after the data arrives already has it.
    expect(seen[before]).toEqual(["from-db", true]);
  });

  it("seeds from localStorage before the query resolves", () => {
    localStorage.setItem("setting:my_key", JSON.stringify("stored-value"));

    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value"),
    );

    expect(result.current[0]).toBe("stored-value");
  });

  /**
   * Regression test for a real hydration-mismatch bug: reading localStorage
   * inside the useState lazy initializer meant the value returned differed
   * between SSR (no window, always defaultValue) and the client's very
   * first synchronous render (window present, reads localStorage
   * immediately) — a same-render server/client branch. The initial
   * synchronous state produced by the hook (before React flushes any
   * effects) must always be defaultValue, regardless of what's in
   * localStorage; the stored value may only arrive via an effect, i.e.
   * after the render React would have used to reconcile against SSR HTML.
   */
  it("returns defaultValue synchronously before effects flush, even when localStorage has a stored value", () => {
    localStorage.setItem("setting:my_key", JSON.stringify("stored-value"));

    let syncValue: string | undefined;
    function useProbe() {
      const [value] = usePersistedSetting<string>("my_key", "default-value");
      // Capture the FIRST render's value before any subsequent re-render
      // (triggered by the mount effect's setState) can overwrite it.
      if (syncValue === undefined) syncValue = value;
      return value;
    }

    renderHook(() => useProbe());

    expect(syncValue).toBe("default-value");
  });

  it("falls back to defaultValue when nothing is in localStorage", () => {
    const { result } = renderHook(() =>
      usePersistedSetting<string>("unset_key", "default-value"),
    );

    expect(result.current[0]).toBe("default-value");
  });

  it("adopts the DB value once the query resolves", () => {
    list([{ key: "my_key", value: "db-value" }]);

    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value"),
    );

    expect(result.current[0]).toBe("db-value");
  });

  it("optimistically updates local state and fires the mutation on setValue", () => {
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value"),
    );

    act(() => {
      result.current[1]("new-value");
    });

    expect(result.current[0]).toBe("new-value");
    expect(localStorage.getItem("setting:my_key")).toBe(
      JSON.stringify("new-value"),
    );
    expect(mutationCalls(UPSERT)).toEqual([
      { key: "my_key", value: "new-value" },
    ]);
    expect(mutationCallOptions(UPSERT)).toEqual([
      expect.objectContaining({ onSettled: expect.any(Function) }),
    ]);
  });

  it("does not let a late-settling OLDER write's onSettled clear the guard while a NEWER write is pending (M42)", () => {
    const { result, rerender } = renderHook(
      ({ dbValue }: { dbValue: string | undefined }) => {
        list(
          dbValue !== undefined
            ? [{ key: "my_key", value: dbValue }]
            : undefined,
        );
        return usePersistedSetting<string>("my_key", "default-value");
      },
      { initialProps: { dbValue: undefined as string | undefined } },
    );

    // Two rapid writes — user types "A" then "B".
    act(() => {
      result.current[1]("A");
    });
    act(() => {
      result.current[1]("B");
    });

    expect(result.current[0]).toBe("B");

    // The OLDER write (A) settles late, after B already started.
    act(() => {
      settleMutation(UPSERT, { index: 0 });
    });

    // A stale DB refetch echoing back the pre-B value must NOT clobber "B",
    // because the guard should still be up (B's write hasn't settled yet).
    act(() => {
      rerender({ dbValue: "A" });
    });
    expect(result.current[0]).toBe("B");

    // Once the NEWER write (B) itself settles, the guard clears and a
    // DB-confirmed value can flow through again.
    act(() => {
      settleMutation(UPSERT);
    });
    act(() => {
      rerender({ dbValue: "B" });
    });
    expect(result.current[0]).toBe("B");
  });

  it("invalidates the settings list query on successful upsert", () => {
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value"),
    );

    act(() => {
      result.current[1]("new-value");
    });
    act(() => {
      settleMutation(UPSERT);
    });

    expect(utilsCalls("settings.appSettings.list.invalidate")).not.toHaveLength(
      0,
    );
  });

  /**
   * Regression coverage for the Contribution/Salary Profile "Activate"
   * bug: the generic settings.appSettings.upsert is adminProcedure-gated
   * (it also carries RBAC config), so routing an "active profile" write
   * through it silently 403'd for a household member who only held the
   * narrower profile permission — the UI had already optimistically
   * flipped, so nothing looked wrong until the component remounted and
   * snapped back. writeVia lets a caller swap in a correctly-permissioned
   * mutation instead; on failure the optimistic value must revert and the
   * user must be told, not left with a silently false "activated" state.
   */
  it("reverts the optimistic value and shows an error toast when writeVia rejects", async () => {
    const writeVia = vi.fn().mockRejectedValue(new Error("FORBIDDEN"));
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value", { writeVia }),
    );

    await act(async () => {
      result.current[1]("new-value");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(writeVia).toHaveBeenCalledWith("new-value");
    expect(mutationCalls(UPSERT)).toHaveLength(0);
    expect(result.current[0]).toBe("default-value");
    expect(localStorage.getItem("setting:my_key")).toBe(
      JSON.stringify("default-value"),
    );
    expect(toast.error).toHaveBeenCalled();
  });

  it("keeps the optimistic value when writeVia succeeds", async () => {
    const writeVia = vi.fn().mockResolvedValue({ ok: true });
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value", { writeVia }),
    );

    await act(async () => {
      result.current[1]("new-value");
      await Promise.resolve();
    });

    expect(result.current[0]).toBe("new-value");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("reverts the optimistic value and shows an error toast when the default upsert path rejects", () => {
    const { result } = renderHook(() =>
      usePersistedSetting<string>("my_key", "default-value"),
    );

    act(() => {
      result.current[1]("new-value");
    });
    expect(result.current[0]).toBe("new-value");

    act(() => {
      settleMutation(UPSERT, { error: new Error("FORBIDDEN") });
    });

    expect(result.current[0]).toBe("default-value");
    expect(toast.error).toHaveBeenCalled();
  });
});
