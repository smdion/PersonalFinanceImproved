import { isTaxFreeBucket, tracksRothBasis } from "@/lib/config/account-types";
import type { AccountAnalysisEntry } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";

/** An entry whose Roth basis the page edits: a Roth part of a performance
 *  account owned by one of the household's people (the analysis sets
 *  `ownerName` only for an owner among them; the save refuses any other). */
export function hasEditableRothBasis(
  entry: AccountAnalysisEntry,
): entry is AccountAnalysisEntry & {
  performanceAccountId: number;
  ownerPersonId: number;
  ownerName: string;
} {
  return (
    isTaxFreeBucket(entry.taxType) &&
    tracksRothBasis(entry.category) &&
    entry.performanceAccountId != null &&
    entry.ownerPersonId != null &&
    entry.ownerName != null
  );
}
