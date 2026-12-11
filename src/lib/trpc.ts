"use client";

import { createTRPCReact } from "@trpc/react-query";
import {
  httpBatchLink,
  httpBatchStreamLink,
  splitLink,
  type TRPCClientErrorLike,
} from "@trpc/client";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/routers";

export const trpc = createTRPCReact<AppRouter>();

/** The engine's queries take seconds, so they batch apart from the cheap ones. */
const isEngineQuery = (path: string) => path.startsWith("projection.compute");

/**
 * The client's links: queries stream, each result arriving when it is ready, in two batches
 * (engine queries and the rest). Mutations keep a whole-response batch, because one can set a
 * cookie (the demo profile's).
 */
export function trpcLinks(url: string) {
  return [
    splitLink<AppRouter>({
      condition: (op) => op.type === "mutation",
      true: httpBatchLink({ url }),
      // Two links alike on purpose: each one batches only its own queries.
      false: splitLink({
        condition: (op) => isEngineQuery(op.path),
        true: httpBatchStreamLink({ url }),
        false: httpBatchStreamLink({ url }),
      }),
    }),
  ];
}

/**
 * Derived tRPC I/O types; use these instead of hand-copying a procedure's shape,
 * e.g. `RouterOutputs["budget"]["updateItemAmounts"]`.
 */
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type RouterInputs = inferRouterInputs<AppRouter>;
/** A failed query's error, for a hook that reports one of several. */
export type RouterError = TRPCClientErrorLike<AppRouter>;
