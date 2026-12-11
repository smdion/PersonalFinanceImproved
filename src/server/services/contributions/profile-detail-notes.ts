/** A Contribution Profile's editor detail, with the notes naming what its read left out. */
import { readContributionActiveFields } from "@/lib/db/stored-active-fields";
import { loadContributionProfileDetail } from "@/server/services/contributions/profile-detail";
import { profileNotes } from "@/server/services/contributions/active-field-notes";

/** loadContributionProfileDetail with its fields as read, its notes (profileNotes) and each
 *  entry its read left out in `missing`, for the screen to show as missing (`fields` null:
 *  the whole entry). */
export async function loadContributionProfileDetailNoted(
  ...args: Parameters<typeof loadContributionProfileDetail>
) {
  const loaded = await loadContributionProfileDetail(...args);
  if (!loaded) return null;
  // The notes group and name the same account rows (one read), so every noted row has a name.
  const { accountRows, ...detail } = loaded;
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
    notes: profileNotes(detail, accountRows, names),
  };
}
