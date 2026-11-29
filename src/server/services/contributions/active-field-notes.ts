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
type NotedProfile = Pick<
  ContributionProfileRow,
  "id" | "name" | "contributionActiveFields"
>;
/** Each account's and deduction's name, by id. */
type Names = {
  contributionAccounts: ReadonlyMap<string, string>;
  deductions: ReadonlyMap<string, string>;
};

/** Every note on what `profile` stores, each entry named as `names` has it (by id); an
 *  entry with no name there isn't named. */
export function profileNotes(
  profile: NotedProfile | null | undefined,
  names: Names,
): string[] {
  if (!profile) return [];
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  return unreadableActiveFieldNotes({ name: profile.name, unreadable }, names);
}

/** Whether `profile` has a note (profileNotes). */
function hasNotes(
  profile: NotedProfile | null | undefined,
): profile is NotedProfile {
  if (!profile) return false;
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const { root, buckets, entries } = unreadable;
  return root || buckets.length > 0 || entries.length > 0;
}

/** profileNotes for a page that loads no account names: they're read only when `profile`
 *  has a note. Deductions are named when `deductions` is passed. */
export async function loadProfileNotes(
  db: DbOrTx,
  profile: NotedProfile | null | undefined,
  accounts: Naming["accounts"],
  jobs: Naming["jobs"],
  deductions: readonly { id: number; deductionName: string }[] = [],
): Promise<string[]> {
  if (!hasNotes(profile)) return [];
  const [performanceAccounts, people] = await Promise.all([
    db.select().from(schema.performanceAccounts),
    getAllPeople(db),
  ]);
  return profileNotes(profile, {
    contributionAccounts: accountNamesOf({
      accounts,
      jobs,
      performanceAccounts,
      people,
    }),
    deductions: new Map(deductions.map((d) => [String(d.id), d.deductionName])),
  });
}

/** What `profile`'s read left out that `job`'s net pay reads: its person's accounts (the
 *  IRS cap spans them), its `deductions`, or a root or bucket either is in. */
export async function jobReadNotes(
  db: DbOrTx,
  profile: ContributionProfileRow | null | undefined,
  job: { id: number; personId: number },
  deductions: readonly { id: number; deductionName: string }[],
): Promise<string[]> {
  if (!hasNotes(profile)) return [];
  const [accounts, jobs, performanceAccounts, people] = await Promise.all([
    getActiveContributionAccountsByType(db),
    db.select().from(schema.jobs),
    db.select().from(schema.performanceAccounts),
    getAllPeople(db),
  ]);
  const ofJob = accounts.known.filter(
    (a) => a.jobId === job.id || a.personId === job.personId,
  );
  const names: Names = {
    contributionAccounts: accountNamesOf({
      accounts: ofJob,
      jobs,
      performanceAccounts,
      people,
    }),
    deductions: new Map(deductions.map((d) => [String(d.id), d.deductionName])),
  };
  const { unreadable } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const named = (bucket: keyof Names) => names[bucket].size > 0;
  const read = {
    root:
      unreadable.root && (named("contributionAccounts") || named("deductions")),
    buckets: unreadable.buckets.filter(named),
    entries: unreadable.entries,
  };
  return unreadableActiveFieldNotes(
    { name: profile.name, unreadable: read },
    names,
  );
}

/** loadAndApplyContribProfile, with `notes` naming what the profile stores (profileNotes). */
export async function loadAndApplyProfileNoted(
  ...[db, profileId, ...rest]: Parameters<typeof loadAndApplyContribProfile>
) {
  const profile = await fetchContributionProfile(db, profileId);
  const [accounts, jobs] = rest;
  return {
    ...applyContribProfileRow(profile, ...rest),
    notes: await loadProfileNotes(db, profile, accounts, jobs),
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
 *  `switchProfiles`, by id): negative matches, then each profile's profileNotes. */
export function contributionProfileNotes(
  data: RetirementData,
  switchProfiles: ReadonlyMap<number, ContributionProfileRow>,
): string[] {
  const names: Names = {
    contributionAccounts: accountNamesOf({
      accounts: data.allContribsRaw,
      jobs: data.allJobs,
      performanceAccounts: data.perfAccounts,
      people: data.people,
    }),
    deductions: new Map(),
  };
  const notes = new Set<string>();
  for (const profile of [
    data.contributionProfileRow,
    ...switchProfiles.values(),
  ])
    for (const note of profileNotes(profile, names)) notes.add(note);
  return [...negativeMatchNotes(data, switchProfiles.values()), ...notes];
}
