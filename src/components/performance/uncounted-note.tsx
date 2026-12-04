"use client";

/** Names a category row holding money that no account row of its year
 *  counts: on the Performance year row and in the finalize review. */
import { Badge } from "@/components/ui/badge";
import {
  UNCOUNTED_ROW_HELP,
  UNCOUNTED_ROW_LABEL,
} from "@/lib/config/display-labels";

export function UncountedNote({
  row,
}: {
  row: { uncountedByAccounts: boolean } | undefined;
}) {
  if (!row?.uncountedByAccounts) return null;
  return (
    <Badge color="amber" className="rounded-full" title={UNCOUNTED_ROW_HELP}>
      {UNCOUNTED_ROW_LABEL}
    </Badge>
  );
}
