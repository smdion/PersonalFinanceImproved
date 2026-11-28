/** The notes naming each field or entry of a Contribution Profile that this version can't
 *  read: left out of the read, kept as stored. */
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { getAllPeople } from "@/server/data/people";
import { getActiveContributionAccountsByType } from "@/server/data/contribution-accounts";
import {
  readContributionActiveFields,
  unreadableActiveFieldNotes,
} from "@/lib/db/stored-active-fields";
import type { RetirementData } from "@/server/services/projection/engine-payload/load";
import { contributionAccountName } from "./account-name";
import { negativeMatchNotes } from "./negative-match-notes";
import {
  applyContribProfileRow,
  fetchContributionProfile,
  type loadAndApplyContribProfile,
} from "./profile";

type ContributionProfileRow = typeof schema.contributionProfiles.$inferSelect;

/** The notes for `profile`, each account named as `accountNames` has it (by id); an
 *  entry with no name there isn't named. With `deductionNames`, only what touches the
 *  named accounts and deductions: a root or bucket counts where one is named in it. */
export function profileReadNotes(
  profile: ContributionProfileRow | null | undefined,
  accountNames: ReadonlyMap<string, string>,
  deductionNames?: ReadonlyMap<string, string>,
): string[] {
  if (!profile) return [];
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const names = {
    contributionAccounts: accountNames,
    deductions: deductionNames ?? new Map<string, string>(),
  };
  const named = (bucket: keyof typeof names) => names[bucket].size > 0;
  const scoped = deductionNames && {
    root:
      unreadable.root && (named("contributionAccounts") || named("deductions")),
    buckets: unreadable.buckets.filter(named),
    entries: unreadable.entries,
  };
  return unreadableActiveFieldNotes(
    { name: profile.name, unreadable: scoped ?? unreadable },
    names,
  );
}

/** profileReadNotes for a page that loads no account names: they're read only when
 *  `profile` holds something this version can't read. `deductions` scopes as there. */
export async function loadProfileReadNotes(
  db: DbOrTx,
  profile: ContributionProfileRow | null | undefined,
  accounts: Naming["accounts"],
  jobs: Naming["jobs"],
  deductions?: readonly { id: number; deductionName: string }[],
): Promise<string[]> {
  if (!holdsUnreadable(profile)) return [];
  const [performanceAccounts, people] = await Promise.all([
    db.select().from(schema.performanceAccounts),
    getAllPeople(db),
  ]);
  return profileReadNotes(
    profile,
    accountNamesOf({ accounts, jobs, performanceAccounts, people }),
    deductions &&
      new Map(deductions.map((d) => [String(d.id), d.deductionName])),
  );
}

/** Whether a read of `profile` leaves anything out. */
function holdsUnreadable(
  profile: ContributionProfileRow | null | undefined,
): profile is ContributionProfileRow {
  if (!profile) return false;
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const { root, buckets, entries } = unreadable;
  return root || buckets.length > 0 || entries.length > 0;
}

/** The notes on what `profile`'s read left out for `job`'s net pay: its person's
 *  accounts (the IRS cap spans them) and its `deductions`; no reads without one. */
export async function jobReadNotes(
  db: DbOrTx,
  profile: ContributionProfileRow | null | undefined,
  job: { id: number; personId: number },
  deductions: readonly { id: number; deductionName: string }[],
): Promise<string[]> {
  if (!holdsUnreadable(profile)) return [];
  const [accounts, jobs] = await Promise.all([
    getActiveContributionAccountsByType(db),
    db.select().from(schema.jobs),
  ]);
  const ofJob = accounts.known.filter(
    (a) => a.jobId === job.id || a.personId === job.personId,
  );
  return loadProfileReadNotes(db, profile, ofJob, jobs, deductions);
}

/** loadAndApplyContribProfile, with `notes` naming what the profile's read left out. */
export async function loadAndApplyProfileNoted(
  ...[db, profileId, ...rest]: Parameters<typeof loadAndApplyContribProfile>
) {
  const profile = await fetchContributionProfile(db, profileId);
  const [accounts, jobs] = rest;
  return {
    ...applyContribProfileRow(profile, ...rest),
    notes: await loadProfileReadNotes(db, profile, accounts, jobs),
  };
}

/** What naming the accounts reads. */
type Naming = {
  accounts: readonly Parameters<typeof contributionAccountName>[0][];
  jobs: Parameters<typeof contributionAccountName>[1]["jobs"];
  performanceAccounts: readonly (typeof schema.performanceAccounts.$inferSelect)[];
  people: readonly { id: number; name: string }[];
};

/** Each contribution account's name, by id. */
function accountNamesOf(naming: Naming): Map<string, string> {
  const performanceAccountsById = new Map(
    naming.performanceAccounts.map((p) => [p.id, p]),
  );
  const nameMap = new Map(naming.people.map((p) => [p.id, p.name]));
  return new Map(
    naming.accounts.map((account) => [
      String(account.id),
      contributionAccountName(
        account,
        { performanceAccountsById, jobs: naming.jobs },
        nameMap,
      ),
    ]),
  );
}

/** The projection's notes on the Contribution Profiles it reads (the active one and
 *  `switchProfiles`, by id): negative matches, then what a read left out. */
export function contributionProfileNotes(
  data: RetirementData,
  switchProfiles: ReadonlyMap<number, ContributionProfileRow>,
): string[] {
  return [
    ...negativeMatchNotes(data, switchProfiles.values()),
    ...contributionProfileReadNotes(data, switchProfiles.values()),
  ];
}

/** The projection's notes: the active profile's and each one a "Changes by year" row
 *  switches to, by account name. */
function contributionProfileReadNotes(
  data: RetirementData,
  switchProfiles: Iterable<ContributionProfileRow>,
): string[] {
  const accountNames = accountNamesOf({
    accounts: data.allContribsRaw,
    jobs: data.allJobs,
    performanceAccounts: data.perfAccounts,
    people: data.people,
  });
  const notes = new Set<string>();
  for (const profile of [data.contributionProfileRow, ...switchProfiles])
    for (const note of profileReadNotes(profile, accountNames)) notes.add(note);
  return [...notes];
}
