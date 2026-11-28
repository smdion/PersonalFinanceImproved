/** A Contribution Profile's editor detail, with the notes naming what its read left out. */
import { unreadableActiveFieldNotes } from "@/lib/db/stored-active-fields";
import { loadContributionProfileDetail } from "@/server/services/contributions/profile-detail";

/** loadContributionProfileDetail, each entry its read left out named by its
 *  account's or deduction's name instead of passed on. */
export async function loadContributionProfileDetailNoted(
  ...args: Parameters<typeof loadContributionProfileDetail>
) {
  const detail = await loadContributionProfileDetail(...args);
  if (!detail) return null;
  const { unreadable, ...rest } = detail;
  const names = {
    contributionAccounts: new Map(
      rest.accountDetails.map((a) => [String(a.id), a.accountName]),
    ),
    deductions: new Map(
      rest.deductionDetails.map((d) => [String(d.id), d.deductionName]),
    ),
  };
  return {
    ...rest,
    notes: unreadableActiveFieldNotes({ name: rest.name, unreadable }, names),
  };
}
