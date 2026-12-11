/** The notes on what a Contribution Profile stores: each field or entry this version can't
 *  read (left out of the read), and matched splits (matched once); all kept as stored. */
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { getAllPeople } from "@/server/data/people";
import { getActiveContributionAccountsByType } from "@/server/data/contribution-accounts";
import {
  readContributionActiveFields,
  unreadableActiveFieldNotes,
} from "@/lib/db/stored-active-fields";
import type { RetirementData } from "@/server/services/projection/engine-payload/load";
import { matchedSiblings } from "@/lib/pure/contributions/employer-match";
import { formatList } from "@/lib/utils/format-list";
import { toNumber } from "@/lib/utils/numbers";
import { PERCENT_MATCH, percentFromRate } from "@/lib/utils/match-rate";
import { matchCapAbovePayNote } from "@/lib/config/display-labels";
import { contributionAccountName } from "./account-name";
import { negativeMatchNotes } from "./negative-match-notes";
import {
  applyContribActiveFields,
  applyContribProfileRow,
  fetchContributionProfile,
  type loadAndApplyContribProfile,
} from "./profile";

type ContributionProfileRow = typeof schema.contributionProfiles.$inferSelect;
type NotedProfile = Pick<
  ContributionProfileRow,
  "id" | "name" | "contributionActiveFields"
>;
type AccountRow = typeof schema.contributionAccounts.$inferSelect;
/** Each account's and deduction's name, by id. */
type Names = {
  contributionAccounts: ReadonlyMap<string, string>;
  deductions: ReadonlyMap<string, string>;
};

/** Every note on what `profile` stores, each entry named as `names` has it (by id): its
 *  matched splits among `accounts` (matched once), match caps above pay, then what its read
 *  left out. */
export function profileNotes(
  profile: NotedProfile | null | undefined,
  accounts: readonly AccountRow[],
  names: Names,
): string[] {
  if (!profile) return [];
  const read = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const rows = applyContribActiveFields(accounts, read.contributionAccounts);
  return [
    ...matchedSplitNotes(profile.name, rows, names.contributionAccounts),
    ...capAbovePayNotes(profile.name, rows, names.contributionAccounts),
    ...unreadableActiveFieldNotes(
      { name: profile.name, unreadable: read.unreadable },
      names,
    ),
  ];
}

/** One note per match group of `rows` with more than one matched split (matchedSiblings),
 *  in the profile named `profileName`. */
function matchedSplitNotes(
  profileName: string,
  rows: Parameters<typeof matchedSiblings>[0],
  accountNames: ReadonlyMap<string, string>,
): string[] {
  return matchedSiblings(rows).map((group) => {
    const splits = splitNames(group, accountNames);
    return `These splits of one account at the employer each have an employer match in the Contribution Profile "${profileName}": ${formatList(splits)}. The projection matches them once, on ${splits[0]}'s terms. Set the match on one of them only, on the Contributions page with that profile open.`;
  });
}

/** A noted account's name. Each caller names the rows it read, so an id with no name is a
 *  bug: it throws. */
function accountNameOf(id: number, names: ReadonlyMap<string, string>) {
  const name = names.get(String(id));
  if (name === undefined) throw new Error(`Account ${id} has no name`);
  return name;
}

/** A matched group's accounts by name, the one matched on first. */
export function splitNames(
  group: { used: number; ignored: number[] },
  names: ReadonlyMap<string, string>,
): string[] {
  return [group.used, ...group.ignored].map((id) => accountNameOf(id, names));
}

/** Whether a row's percent match has a cap saved above 1 (100% of pay), which reads as no
 *  cap; the stored value is kept. */
function capAbovePay(row: AccountRow): boolean {
  return (
    row.employerMatchType === PERCENT_MATCH &&
    toNumber(row.employerMaxMatchPct) > 1
  );
}

/** One note per row of `rows` whose match cap is above pay (capAbovePay), in `profileName`. */
function capAbovePayNotes(
  profileName: string,
  rows: readonly AccountRow[],
  names: ReadonlyMap<string, string>,
): string[] {
  return rows.filter(capAbovePay).map((row) => {
    const stored = row.employerMaxMatchPct;
    const saved = percentFromRate(stored) ?? String(stored);
    return matchCapAbovePayNote(
      accountNameOf(row.id, names),
      profileName,
      saved,
    );
  });
}

/** Whether `profile` has a note (profileNotes) over `accounts`. */
function hasNotes(
  profile: NotedProfile | null | undefined,
  accounts: readonly AccountRow[],
): profile is NotedProfile {
  if (!profile) return false;
  const read = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  if (holdsUnreadable(read.unreadable)) return true;
  const rows = applyContribActiveFields(accounts, read.contributionAccounts);
  return matchedSiblings(rows).length > 0 || rows.some(capAbovePay);
}

/** Whether a read left anything out. */
function holdsUnreadable({
  root,
  buckets,
  entries,
}: ReturnType<typeof readContributionActiveFields>["unreadable"]): boolean {
  return root || buckets.length > 0 || entries.length > 0;
}

/** profileNotes for a page that loads no account names: they're read only when `profile`
 *  has a note. Deductions are named when `deductions` is passed. */
export async function loadProfileNotes(
  db: DbOrTx,
  profile: NotedProfile | null | undefined,
  accounts: readonly AccountRow[],
  jobs: Naming["jobs"],
  deductions: readonly { id: number; deductionName: string }[] = [],
): Promise<string[]> {
  if (!hasNotes(profile, accounts)) return [];
  const [performanceAccounts, people] = await Promise.all([
    db.select().from(schema.performanceAccounts),
    getAllPeople(db),
  ]);
  return profileNotes(profile, accounts, {
    contributionAccounts: accountNamesOf({
      accounts,
      jobs,
      performanceAccounts,
      people,
    }),
    deductions: new Map(deductions.map((d) => [String(d.id), d.deductionName])),
  });
}

/** What in `profile`'s read can move a job's net pay (capped over the household): its matched
 *  splits, since the match counts toward the limits, then what it left out (any account's
 *  entry, its `deductions`, or a root or bucket either is in). */
export async function jobReadNotes(
  db: DbOrTx,
  profile: ContributionProfileRow | null | undefined,
  deductions: readonly { id: number; deductionName: string }[],
): Promise<string[]> {
  if (!profile) return [];
  const { unreadable, contributionAccounts } = readContributionActiveFields(
    profile.contributionActiveFields,
    profile.id,
  );
  const accounts = await getActiveContributionAccountsByType(db);
  const rows = applyContribActiveFields(accounts.known, contributionAccounts);
  if (!holdsUnreadable(unreadable) && matchedSiblings(rows).length === 0)
    return [];
  const [jobs, performanceAccounts, people] = await Promise.all([
    db.select().from(schema.jobs),
    db.select().from(schema.performanceAccounts),
    getAllPeople(db),
  ]);
  const names: Names = {
    contributionAccounts: accountNamesOf({
      accounts: accounts.known,
      jobs,
      performanceAccounts,
      people,
    }),
    deductions: new Map(deductions.map((d) => [String(d.id), d.deductionName])),
  };
  const named = (bucket: keyof Names) => names[bucket].size > 0;
  const read = {
    root:
      unreadable.root && (named("contributionAccounts") || named("deductions")),
    buckets: unreadable.buckets.filter(named),
    entries: unreadable.entries,
  };
  return [
    ...matchedSplitNotes(profile.name, rows, names.contributionAccounts),
    ...unreadableActiveFieldNotes(
      { name: profile.name, unreadable: read },
      names,
    ),
  ];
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
export function accountNamesOf(naming: Naming): Map<string, string> {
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
    for (const note of profileNotes(profile, data.allContribsRaw, names))
      notes.add(note);
  return [...negativeMatchNotes(data, switchProfiles.values()), ...notes];
}
