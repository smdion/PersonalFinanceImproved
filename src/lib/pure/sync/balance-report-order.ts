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
