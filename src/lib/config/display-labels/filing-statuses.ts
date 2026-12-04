// Filing status labels: each status as read on screen, and where a status
// not saved for the household came from.

import {
  filingTable,
  parseReturnFilingStatus,
  type ReturnFilingStatusSpelling,
} from "@/lib/config/filing-status";

/** How each filing status reads on screen — never the short code. Ledgr
 *  has no married-filing-separately status. */
export const FILING_STATUS_LABELS: Record<ReturnFilingStatusSpelling, string> =
  {
    MFJ: "Married filing jointly",
    Single: "Single",
    HOH: "Head of household",
    QSS: "Qualifying surviving spouse",
  };
/** The label for a stored status; an unknown one is shown as stored. */
export function filingStatusLabel(status: string): string {
  const known = parseReturnFilingStatus(status);
  return known ? filingTable(FILING_STATUS_LABELS, known) : status;
}

/** Where a filing status not saved for the household came from (the
 *  sources lib/pure/tax/filing-status.ts names besides "household"). */
export const FILING_STATUS_SOURCE_LABELS: Record<
  "retirementProfile" | "w4",
  string
> = {
  retirementProfile: "the Retirement Profile",
  w4: "the W-4",
};
