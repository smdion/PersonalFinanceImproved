/** The checks a Contribution Profile save runs on the entries it writes. */
import { TRPCError } from "@trpc/server";
import { inArray } from "drizzle-orm";
import { JOINT_PERCENT_REFUSED } from "@/lib/config/display-labels";
import * as schema from "@/lib/db/schema";
import { isJointPercentRow } from "@/lib/pure/contributions/row-pay";
import type { Db } from "@/lib/db";

/**
 * Refuse profile fields that would give a joint account with no job a percent (isJointPercentRow),
 * each read over its account's stored fields. Every write that sets a method or a match type runs it.
 */
export async function assertNoJointPercent(
  db: Db,
  entries:
    | Record<
        string,
        { contributionMethod?: string; employerMatchType?: string | null }
      >
    | undefined,
): Promise<void> {
  const ids = Object.keys(entries ?? {}).map(Number);
  if (!entries || ids.length === 0) return;
  const accounts = await db
    .select({
      id: schema.contributionAccounts.id,
      ownership: schema.contributionAccounts.ownership,
      jobId: schema.contributionAccounts.jobId,
      employerMatchType: schema.contributionAccounts.employerMatchType,
    })
    .from(schema.contributionAccounts)
    .where(inArray(schema.contributionAccounts.id, ids));
  for (const account of accounts) {
    const entry = entries[String(account.id)];
    const row = {
      ...account,
      contributionMethod: entry?.contributionMethod,
      employerMatchType: entry?.employerMatchType ?? account.employerMatchType,
    };
    if (isJointPercentRow(row))
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          row.contributionMethod === "percent_of_salary"
            ? JOINT_PERCENT_REFUSED.salary
            : JOINT_PERCENT_REFUSED.match,
      });
  }
}
