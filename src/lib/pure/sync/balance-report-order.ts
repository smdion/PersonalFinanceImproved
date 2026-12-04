/** Which of two SimpleFIN balance reports for one account is kept. Its SQL
 *  form is the account upsert's `newerReport` (accounts.ts): change both
 *  together. */

/**
 * Whether a report's balance and date replace the stored pair: yes unless both
 * are dated and the report is older (balance-date is when the balance became
 * what it is). An undated report counts as seen now; a tie replaces.
 */
export function replacesStoredBalance(
  reportDate: Date | null,
  storedDate: Date | null,
): boolean {
  return !(reportDate && storedDate && reportDate < storedDate);
}

/**
 * One report per account from one answer: a repeated id keeps its newest copy.
 * Every copy is seen now, so an undated copy is the newest; a tie goes to the
 * later copy.
 */
export function newestCopyPerAccount<
  T extends { id: string; balanceDate: Date | null },
>(accounts: readonly T[]): T[] {
  const newest = new Map<string, T>();
  for (const copy of accounts) {
    const kept = newest.get(copy.id);
    const older =
      kept &&
      copy.balanceDate &&
      (!kept.balanceDate || copy.balanceDate < kept.balanceDate);
    if (!older) newest.set(copy.id, copy);
  }
  return [...newest.values()];
}
