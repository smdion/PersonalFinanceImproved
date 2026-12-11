import { TRPCError } from "@trpc/server";

/** Finalizing stores the year's cash and other liabilities for good, so it refuses while a
 *  mapped account the budget app doesn't list would be left out of them, naming the count. */
export function refuseMissingMapped(
  year: number,
  cashAccounts: number,
  creditCards: number,
): void {
  const total = cashAccounts + creditCards;
  if (total === 0) return;
  const named = (
    [
      [cashAccounts, "cash account"],
      [creditCards, "credit card"],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, noun]) => `${count} mapped ${noun}${count === 1 ? "" : "s"}`);
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: `${named.join(" and ")} ${total === 1 ? "isn't" : "aren't"} in your budget app's account list (closed, deleted or not synced yet), so ${year}'s net worth would leave ${total === 1 ? "it" : "them"} out. Sync your budget app or fix the account mappings in Settings → Integrations, then finalize.`,
  });
}
