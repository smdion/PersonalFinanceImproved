/** Stored rows that name a gone row, as on a database without foreign-key
 *  checks: read, never refused; left out where they can't count, and named. */
import { accountDisplayName } from "@/lib/utils/format";
import { resolveOwner } from "@/lib/utils/resolve-owner";

type AccountRowRef = {
  year: number;
  performanceAccountId: number | null;
  ownerPersonId: number | null;
  institution: string;
  accountLabel: string;
};
type NamedAccount = Parameters<typeof accountDisplayName>[0] & {
  ownerPersonId: number | null;
};

const ownerGone = (id: number | null, peopleMap: Map<number, string>) =>
  resolveOwner(id, peopleMap).kind === "gone";

/** The row an owner's money groups under: the person's id, "joint" for no
 *  owner, or one "gone" row for every owner not among the people. */
export function ownerGroupKey(
  id: number | null,
  peopleMap: Map<number, string>,
): number | "joint" | "gone" {
  const owner = resolveOwner(id, peopleMap);
  return owner.kind === "person" ? owner.id : owner.kind;
}

/** One note per account whose stored owner isn't among the people: no
 *  person's figures count it. */
export function goneOwnerNotes(
  accounts: NamedAccount[],
  peopleMap: Map<number, string>,
): string[] {
  const names = accounts
    .filter((a) => ownerGone(a.ownerPersonId, peopleMap))
    .map((a) => accountDisplayName(a));
  return [...new Set(names)].map(
    (name) =>
      `Account "${name}" names an owner who isn't among the household's people, so no person's figures count it. Set its owner.`,
  );
}

/** The account rows whose performance account is there, and a note for each
 *  row left out and each account or row that names an owner not among the people. */
export function readablePerformanceRows<R extends AccountRowRef>(
  accounts: R[],
  masters: (NamedAccount & { id: number })[],
  basisRows: { performanceAccountId: number; ownerPersonId: number }[],
  peopleMap: Map<number, string>,
): { accounts: R[]; notes: string[] } {
  const ids = new Set(masters.map((m) => m.id));
  const hasMaster = (r: R) =>
    r.performanceAccountId != null && ids.has(r.performanceAccountId);
  const rowOwnerGone = new Set(
    [...accounts, ...basisRows]
      .filter((r) => ownerGone(r.ownerPersonId, peopleMap))
      .map((r) => r.performanceAccountId),
  );
  return {
    accounts: accounts.filter(hasMaster),
    notes: [
      ...accounts
        .filter((r) => !hasMaster(r))
        .map(
          (r) =>
            `The ${r.year} row "${r.institution}: ${r.accountLabel}" belongs to no performance account, so this page leaves it out. Restore its account, or delete the row.`,
        ),
      ...goneOwnerNotes(masters, peopleMap),
      ...masters
        .filter(
          (m) =>
            rowOwnerGone.has(m.id) && !ownerGone(m.ownerPersonId, peopleMap),
        )
        .map(
          (m) =>
            `A year row or Roth basis of "${accountDisplayName(m)}" names an owner who isn't among the household's people, so it shows with no owner. Set that row's owner.`,
        ),
    ],
  };
}
