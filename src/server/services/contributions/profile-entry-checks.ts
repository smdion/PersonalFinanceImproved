/** The checks a contribution save (a Contribution Profile's entries, or an account) runs. */
import { TRPCError } from "@trpc/server";
import { inArray } from "drizzle-orm";
import {
  JOINT_PAYROLL_REFUSED,
  JOINT_PERCENT_REFUSED,
} from "@/lib/config/display-labels";
import * as schema from "@/lib/db/schema";
import { readContributionActiveFields } from "@/lib/db/stored-active-fields";
import {
  isJointPayrollRow,
  isJointPercentRow,
} from "@/lib/pure/contributions/row-pay";
import { newMatchedSiblings } from "@/lib/pure/contributions/employer-match";
import { formatList } from "@/lib/utils/format-list";
import type { Db, DbOrTx } from "@/lib/db";
import { getAllPeople } from "@/server/data/people";
import { assertWithinIrsLimits } from "./caps";
import { accountNamesOf, splitNames } from "./active-field-notes";
import { applyContribActiveFields } from "./profile";

type SaveCheck = Parameters<typeof assertWithinIrsLimits>[1];

/** A contribution save's checks: refuseNewMatchedSiblings, then the IRS limits. */
export async function assertContributionSave(
  db: Db,
  check: SaveCheck,
  asOf: Date,
): Promise<void> {
  await refuseNewMatchedSiblings(db, check);
  await assertWithinIrsLimits(db, check, asOf);
}

/** Refuse an account save that leaves a joint account with no job on a match on a percent of its
 *  contribution (isJointPercentRow) or on Payroll Deduction (isJointPayrollRow); an update passes
 *  its sent fields over the stored ones. */
export function assertJointAccountSave(
  row: Parameters<typeof isJointPayrollRow>[0] &
    Parameters<typeof isJointPercentRow>[0],
): void {
  if (isJointPercentRow(row))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: JOINT_PERCENT_REFUSED.match,
    });
  if (isJointPayrollRow(row))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: JOINT_PAYROLL_REFUSED,
    });
}

/** A new profile's entries: assertNoJointPercent, then refuseNewMatchedSiblings from none. */
export async function assertNewProfileEntries(
  db: Db,
  entries: Record<string, Record<string, unknown>>,
): Promise<void> {
  await assertNoJointPercent(db, entries);
  await refuseNewMatchedSiblings(db, { before: {}, after: entries });
}

/** Refuse a save that adds a matched account to a match group in a Contribution Profile's read
 *  (newMatchedSiblings): a profile save (`after`) on its entries, an account save (`rowsAfter`)
 *  on every profile's. A group already stored, kept or shrunk, saves. */
export async function refuseNewMatchedSiblings(
  db: DbOrTx,
  check: Pick<SaveCheck, "before" | "after" | "rowsAfter">,
): Promise<void> {
  const { before, after, rowsAfter } = check;
  const profileSave = before && after ? { name: null, before, after } : null;
  if (!profileSave && !rowsAfter) return;
  const [accounts, profiles] = await Promise.all([
    db.select().from(schema.contributionAccounts),
    profileSave ? [] : db.select().from(schema.contributionProfiles),
  ]);
  const accountsAfter = accounts.map((a) => ({
    ...a,
    ...rowsAfter?.get(a.id),
  }));
  const judged = profileSave
    ? [profileSave]
    : profiles.map((p) => {
        const entries = readContributionActiveFields(
          p.contributionActiveFields,
          p.id,
        ).contributionAccounts;
        return { name: p.name, before: entries, after: entries };
      });
  for (const profile of judged) {
    const [grown] = newMatchedSiblings(
      applyContribActiveFields(accounts, profile.before),
      applyContribActiveFields(accountsAfter, profile.after),
    );
    if (!grown) continue;
    const [performanceAccounts, jobs, people] = await Promise.all([
      db.select().from(schema.performanceAccounts),
      db.select().from(schema.jobs),
      getAllPeople(db),
    ]);
    const names = accountNamesOf({
      accounts: accountsAfter,
      jobs,
      performanceAccounts,
      people,
    });
    const splits = splitNames(grown, names);
    const where =
      profile.name === null
        ? ""
        : ` in the Contribution Profile "${profile.name}"`;
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Only one of ${formatList(splits)} can have the employer match${where}: they are splits of one account at the employer.`,
    });
  }
}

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
