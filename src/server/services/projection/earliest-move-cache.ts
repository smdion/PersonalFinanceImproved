/**
 * The Relocation tool's earliest-move search results, held in this process by a hash of every
 * value the search reads, so a query that changes only the move year skips the search. A new
 * process starts empty, so a result never outlives the code that computed it.
 */
import type { earliestSafeMove } from "@/lib/pure/retirement/relocation-earliest-move";
import { hashEngineInput } from "@/server/services/projection/projection-cache";

type EarliestMove = ReturnType<typeof earliestSafeMove>;

/** Results held; past this, the oldest goes. */
const MAX_RESULTS = 64;
const results = new Map<string, EarliestMove>();

/** `search`'s result for `inputs` (every value it reads): held, or run and held. */
export function cachedEarliestMove(
  inputs: Record<string, unknown>,
  search: () => EarliestMove,
): EarliestMove {
  const key = hashEngineInput("earliestMove", inputs);
  const held = results.get(key);
  if (held) return held;
  const result = search();
  for (const oldest of results.keys()) {
    if (results.size < MAX_RESULTS) break;
    results.delete(oldest);
  }
  results.set(key, result);
  return result;
}
