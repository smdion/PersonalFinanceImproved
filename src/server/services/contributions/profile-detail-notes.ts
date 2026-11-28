/** A Contribution Profile's editor detail, with the notes naming what its read left out. */
import {
  readContributionActiveFields,
  unreadableActiveFieldNotes,
} from "@/lib/db/stored-active-fields";
import { loadContributionProfileDetail } from "@/server/services/contributions/profile-detail";

/** loadContributionProfileDetail with its fields as read: each entry its read left out
 *  named by its account's or deduction's name, and listed in `missing` for the screen
 *  to show as missing (`fields` null: the whole entry). */
export async function loadContributionProfileDetailNoted(
  ...args: Parameters<typeof loadContributionProfileDetail>
) {
  const detail = await loadContributionProfileDetail(...args);
  if (!detail) return null;
  const { unreadable, ...readFields } = readContributionActiveFields(
    detail.contributionActiveFields,
    detail.id,
  );
  const names = {
    contributionAccounts: new Map(
      detail.accountDetails.map((a) => [String(a.id), a.accountName]),
    ),
    deductions: new Map(
      detail.deductionDetails.map((d) => [String(d.id), d.deductionName]),
    ),
  };
  return {
    ...detail,
    contributionActiveFields: readFields,
    missing: unreadable.entries,
    notes: unreadableActiveFieldNotes({ name: detail.name, unreadable }, names),
  };
}
