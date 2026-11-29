/** A snapshot row's share of its performance account's cost basis. */
import {
  tracksCostBasis,
  type AccountCategory,
} from "@/lib/config/account-types";
import { toNumber } from "@/lib/utils/numbers";
import { roundToCents, sumBy } from "@/lib/utils/math";

type BasisRow = {
  row: { performanceAccountId?: number | null; amount: number };
  category: AccountCategory;
};
type BasisAccount = {
  id: number;
  isActive: boolean;
  accountType: Parameters<typeof tracksCostBasis>[0];
  costBasis: string | null;
};

/** Each row's known basis: its account's cost_basis shared by amount over the
 *  account's rows. null when the row's category or its account's type keeps
 *  no basis, or none is entered; 0 is a real zero basis. */
export function rowBasisOf(
  rows: readonly BasisRow[],
  accounts: readonly BasisAccount[],
): (row: BasisRow) => number | null {
  const byId = new Map(accounts.map((p) => [p.id, p]));
  return ({ row, category }) => {
    const id = row.performanceAccountId;
    if (id == null || !tracksCostBasis(category)) return null;
    const account = byId.get(id);
    if (!account?.isActive || !tracksCostBasis(account.accountType))
      return null;
    if (account.costBasis == null) return null;
    const total = sumBy(
      rows.filter((r) => r.row.performanceAccountId === id),
      (r) => r.row.amount,
    );
    // No positive money in the account's rows: none of the basis is this row's.
    if (!(total > 0)) return 0;
    return roundToCents(
      toNumber(String(account.costBasis)) * (row.amount / total),
    );
  };
}
