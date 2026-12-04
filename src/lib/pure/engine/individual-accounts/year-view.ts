/** What a year states about its account parts: the rows a page lists, and
 *  its money by slice. */
import type {
  IndividualAccountInput,
  IndividualAccountYearBalance,
} from "../../accounts/account-balances.types";
import { isHeldPart } from "@/lib/pure/accounts/account-part";
import type { SliceTotal, YearAccountView } from "../types/year-account-view";

/** A held part shows; a synthetic one never; any other once it holds money. */
function isShown(
  part: IndividualAccountInput,
  row: IndividualAccountYearBalance,
): boolean {
  if (isHeldPart(part)) return true;
  if (part.origin === "synthetic") return false;
  const drawn = row.draw !== undefined && row.draw.withdrawal !== 0;
  return row.balance !== 0 || row.contribution !== 0 || drawn;
}

/** The record fields only some account types carry. */
const OPTIONAL_FIELDS = [
  "costBasis",
  "intentionalContribution",
  "overflowContribution",
  "rampContribution",
] as const;

/** The record's figures added to its slice's running sums. */
function addToSlice(slice: SliceTotal, row: IndividualAccountYearBalance) {
  slice.balance += row.balance;
  slice.contribution += row.contribution;
  slice.employerMatch += row.employerMatch;
  slice.growth += row.growth;
  if (row.draw) slice.withdrawal += row.draw.withdrawal;
  for (const field of OPTIONAL_FIELDS) {
    const value = row[field];
    if (value === undefined) continue;
    const sum = slice[field];
    slice[field] = (sum === undefined ? 0 : sum) + value;
  }
}

/** Each slice's sums over the listed and the synthetic parts' records, in
 *  parts order. */
function sliceTotalsOf(
  parts: IndividualAccountInput[],
  records: IndividualAccountYearBalance[],
): SliceTotal[] {
  const slices = new Map<string, SliceTotal>();
  records.forEach((row, i) => {
    const part = parts[i]!;
    if (part.origin !== "synthetic" && !isShown(part, row)) return;
    const { parentCategory, category, taxType } = row;
    const key = JSON.stringify([parentCategory, category, taxType]);
    let slice = slices.get(key);
    if (!slice) {
      slice = {
        ...(parentCategory !== undefined ? { parentCategory } : {}),
        category,
        taxType,
        balance: 0,
        contribution: 0,
        employerMatch: 0,
        growth: 0,
        withdrawal: 0,
      };
      slices.set(key, slice);
    }
    addToSlice(slice, row);
  });
  return [...slices.values()];
}

/** The year's view from each part's record (`records[i]` is `parts[i]`'s).
 *  A run with no entered account lists no rows, but states its slices. */
export function yearAccountView(
  parts: IndividualAccountInput[],
  records: IndividualAccountYearBalance[],
  holdsRealAccount: boolean,
): YearAccountView {
  return {
    individualAccountBalances: holdsRealAccount
      ? records.filter((row, i) => isShown(parts[i]!, row))
      : [],
    sliceTotals: sliceTotalsOf(parts, records),
  };
}
