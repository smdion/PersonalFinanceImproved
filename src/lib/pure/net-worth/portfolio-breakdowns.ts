/** The latest snapshot's balances grouped for the Portfolio page's overview:
 *  by account type, institution, person, person and tax type, and tax
 *  bucket, and per account. */
import { getDisplayConfig } from "@/lib/config/account-types";
import { taxTypeLabel } from "@/lib/config/display-labels";
import { personDisplayName } from "@/lib/utils/format";
import { withBookedTaxTypes } from "@/lib/pure/net-worth/tax-location";
import {
  goneOwnerNotes,
  ownerGroupKey,
} from "@/lib/pure/investments/gone-rows";
import type { TaxBucketSnapshotAccount } from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import type { StoredAccountType } from "@/lib/config/account-types.types";

/** The stored facts of a snapshot row the breakdowns read. */
type BreakdownRow = Pick<
  TaxBucketSnapshotAccount,
  "taxType" | "subType" | "performanceAccountId" | "ownerPersonId"
> & { accountType: StoredAccountType; institution: string; amount: string };

/** The performance account facts the breakdowns read. */
type BreakdownAccount = {
  id: number;
  accountType: StoredAccountType;
  isActive: boolean;
};

/** Each key's sum, largest first. */
const largestFirst = <K>(sums: Map<K, number>) =>
  Array.from(sums.entries()).sort((a, b) => b[1] - a[1]);

/** The overview's breakdowns, or null for a snapshot that holds no money. */
export function portfolioBreakdowns<P extends BreakdownAccount>(
  snapshotRows: readonly BreakdownRow[],
  performanceAccounts: readonly P[],
  peopleMap: Map<number, string>,
) {
  // Each row's amount parsed once, under its booked tax type
  const accounts = withBookedTaxTypes(snapshotRows).map((a) => ({
    ...a,
    amount: parseFloat(a.amount),
  }));

  const portfolioTotal = accounts.reduce((s, a) => s + a.amount, 0);
  if (portfolioTotal === 0) return null;

  const performanceById = new Map(performanceAccounts.map((p) => [p.id, p]));

  // --- By Account Type ---
  const byAccountType = new Map<string, number>();
  for (const a of accounts) {
    const performance = a.performanceAccountId
      ? performanceById.get(a.performanceAccountId)
      : null;
    const category = performance?.accountType ?? a.accountType;
    byAccountType.set(category, (byAccountType.get(category) ?? 0) + a.amount);
  }
  // A stored account type this version doesn't know shows as itself.
  const accountTypeRows = largestFirst(byAccountType).map(
    ([category, amount]) => ({
      label: getDisplayConfig(category).displayLabel,
      amount,
    }),
  );

  // --- By Institution ---
  const byInstitution = new Map<string, number>();
  for (const a of accounts) {
    byInstitution.set(
      a.institution,
      (byInstitution.get(a.institution) ?? 0) + a.amount,
    );
  }
  const institutionRows = largestFirst(byInstitution).map(
    ([institution, amount]) => ({ label: institution, amount }),
  );

  // --- Per Person (detail: person + taxType) ---
  // Keyed by person id (names aren't unique); every gone owner shares one key.
  const byPersonTaxType = new Map<string, { name: string; amount: number }>();
  for (const a of accounts) {
    const name = personDisplayName(a.ownerPersonId, peopleMap);
    const taxLabel = taxTypeLabel(a.taxType);
    const key = `${ownerGroupKey(a.ownerPersonId, peopleMap)}:${a.taxType}`;
    const existing = byPersonTaxType.get(key);
    const label = `${name} ${taxLabel}`;
    byPersonTaxType.set(key, {
      name: label,
      amount: existing ? existing.amount + a.amount : a.amount,
    });
  }
  const personDetailRows = Array.from(byPersonTaxType.values())
    .sort((a, b) => b.amount - a.amount)
    .map(({ name, amount }) => ({ label: name, amount }));

  // --- Per Person (totals) ---
  const byPerson = new Map<string | number, { name: string; amount: number }>();
  for (const a of accounts) {
    const name = personDisplayName(a.ownerPersonId, peopleMap);
    const key = ownerGroupKey(a.ownerPersonId, peopleMap);
    const existing = byPerson.get(key);
    byPerson.set(key, {
      name,
      amount: existing ? existing.amount + a.amount : a.amount,
    });
  }
  const personRows = Array.from(byPerson.values())
    .sort((a, b) => b.amount - a.amount)
    .map(({ name, amount }) => ({ label: name, amount }));

  // --- By Tax Bucket ---
  const byTaxType = new Map<string, number>();
  for (const a of accounts) {
    const label = taxTypeLabel(a.taxType);
    byTaxType.set(label, (byTaxType.get(label) ?? 0) + a.amount);
  }
  const taxRows = largestFirst(byTaxType).map(([label, amount]) => ({
    label,
    amount,
  }));

  // --- Per-Account bar chart ---
  const balanceByPerformanceId = new Map<number, number>();
  for (const a of accounts) {
    if (a.performanceAccountId) {
      balanceByPerformanceId.set(
        a.performanceAccountId,
        (balanceByPerformanceId.get(a.performanceAccountId) ?? 0) + a.amount,
      );
    }
  }
  const activeAccounts = performanceAccounts
    .filter((p) => p.isActive && balanceByPerformanceId.has(p.id))
    .sort(
      (a, b) =>
        (balanceByPerformanceId.get(b.id) ?? 0) -
        (balanceByPerformanceId.get(a.id) ?? 0),
    );
  const maxBalance = Math.max(
    ...activeAccounts.map((p) => balanceByPerformanceId.get(p.id) ?? 0),
    1,
  );

  return {
    ownerNotes: goneOwnerNotes([...snapshotRows], peopleMap),
    portfolioTotal,
    accountTypeRows,
    institutionRows,
    personDetailRows,
    personRows,
    taxRows,
    activeAccounts,
    balanceByPerformanceId,
    maxBalance,
  };
}
