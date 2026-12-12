"use client";

/**
 * Wraps a mutation ({ mutateAsync, isPending }) with an optimistic cache update and rollback on error.
 * Errors surface through the app-wide mutation-error toast; `undo` adds an Undo toast on success.
 */

import { useCallback, useRef } from "react";
import { toast } from "@/lib/hooks/use-toast";

interface OptimisticMutationOptions<TInput, TPrevious> {
  /**
   * Apply the change to local cache and return the previous state for rollback.
   * May be async (e.g. await a query cancel); the mutation fires once it resolves.
   */
  optimisticUpdate: (input: TInput) => TPrevious | Promise<TPrevious>;
  /**
   * Restore the previous state on error.
   */
  rollback: (previousData: TPrevious) => void;
  /**
   * Called when each mutation settles (success or error), after any
   * rollback. Typical use: invalidate queries to reconcile with the server.
   */
  onSettled?: () => void;
  /**
   * Optional Undo toast after a successful mutation; undoFn receives the
   * original input and should issue the inverse mutation.
   */
  undo?: {
    /** Toast body, e.g., "Removed item" or "Deleted scenario". */
    label: string;
    /** Called when the user clicks Undo within the window. */
    undoFn: (input: TInput) => void;
    /** Window before the toast auto-dismisses (default 5000ms). */
    windowMs?: number;
  };
}

/** `mutateAsync`, not `mutate`: TanStack Query runs `mutate`'s per-call
 *  callbacks for the latest call only, so an earlier edit's failure would go unseen. */
interface GenericMutation<TInput, TOutput> {
  mutateAsync: (input: TInput) => Promise<TOutput>;
  isPending: boolean;
}

interface UseOptimisticMutationReturn<TInput> {
  mutate: (input: TInput) => void;
  isPending: boolean;
}

export function useOptimisticMutation<TInput, TOutput, TPrevious>(
  mutation: GenericMutation<TInput, TOutput>,
  options: OptimisticMutationOptions<TInput, TPrevious>,
): UseOptimisticMutationReturn<TInput> {
  // Each unsettled edit's snapshot by call ordinal; Maps keep insertion (ordinal) order.
  const inflightRef = useRef(new Map<number, { previous: TPrevious }>());
  const callOrdinalRef = useRef(0);
  const lastSavedRef = useRef(0);

  const mutate = useCallback(
    (input: TInput) => {
      const ordinal = ++callOrdinalRef.current;

      // An async update delays the mutation until it resolves; a sync one fires it in the same tick.
      const proceed = (previous: TPrevious) => {
        const inflight = inflightRef.current;
        inflight.set(ordinal, { previous });
        mutation.mutateAsync(input).then(
          () => {
            inflight.delete(ordinal);
            lastSavedRef.current = Math.max(lastSavedRef.current, ordinal);
            if (options.undo) {
              const u = options.undo;
              toast.undo(u.label, () => u.undoFn(input), u.windowMs ?? 5000);
            }
            options.onSettled?.();
          },
          () => {
            // The value before this edit: an earlier refusal may have handed it down.
            const snapshot = inflight.get(ordinal) ?? { previous };
            inflight.delete(ordinal);
            // A later unsettled edit inherits it, since its own snapshot holds
            // this refused value; a later saved edit already holds the screen.
            const later = [...inflight.keys()].find((n) => n > ordinal);
            if (later !== undefined) inflight.set(later, snapshot);
            else if (
              lastSavedRef.current < ordinal &&
              snapshot.previous !== undefined
            )
              options.rollback(snapshot.previous);
            // The failure toast is the app-wide MutationCache.onError's job.
            options.onSettled?.();
          },
        );
      };

      const result = options.optimisticUpdate(input);
      if (result instanceof Promise) {
        void result.then(proceed);
      } else {
        proceed(result);
      }
    },
    [mutation, options],
  );

  return {
    mutate,
    isPending: mutation.isPending,
  };
}
