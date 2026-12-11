/** A synced transaction's money by category, for the readers that sum it. */

type CategoryLine = {
  categoryId: string | null;
  categoryName: string | null;
  /** Dollars, signed (outflow negative). */
  amount: number;
};

/** A synced transaction, as far as its readers sum it. */
export type SyncedTransaction = CategoryLine & {
  date: string;
  deleted: boolean;
  subtransactions?: readonly CategoryLine[];
};

/** Each live transaction's lines: a split's parts, each on its parent's
 *  date, else the transaction itself. A split parent's own category (Actual
 *  can keep one; YNAB's is "Split") never counts beside its parts. */
export function transactionLines(
  transactions: readonly SyncedTransaction[],
): (CategoryLine & { date: string })[] {
  return transactions.flatMap((t) => {
    if (t.deleted) return [];
    const parts = t.subtransactions ?? [];
    return (parts.length ? parts : [t]).map((line) => ({
      categoryId: line.categoryId,
      categoryName: line.categoryName,
      amount: line.amount,
      date: t.date,
    }));
  });
}
