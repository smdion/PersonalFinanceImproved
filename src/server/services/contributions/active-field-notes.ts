/** The projection's notes naming each field or entry of the Contribution Profile it runs on
 *  that this version can't read: left out of the read, kept as stored. */
import {
  readContributionActiveFields,
  unreadableActiveFieldNotes,
} from "@/lib/db/stored-active-fields";
import type { RetirementData } from "@/server/services/projection/engine-payload/load";
import { contributionAccountName } from "./account-name";

/** One note per account entry the read left out or trimmed, by account name;
 *  deductions aren't named here, as the projection reads none. */
export function contributionProfileReadNotes(data: RetirementData): string[] {
  const profile = data.contributionProfileRow;
  if (!profile) return [];
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const performanceAccountsById = new Map(
    data.perfAccounts.map((p) => [p.id, p]),
  );
  const nameMap = new Map(data.people.map((p) => [p.id, p.name]));
  const accountNames = new Map(
    data.allContribsRaw.map((account) => [
      String(account.id),
      contributionAccountName(
        account,
        { performanceAccountsById, jobs: data.allJobs },
        nameMap,
      ),
    ]),
  );
  return unreadableActiveFieldNotes(
    { name: profile.name, unreadable },
    { contributionAccounts: accountNames, deductions: new Map() },
  );
}
