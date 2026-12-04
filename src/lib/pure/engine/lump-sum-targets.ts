/**
 * A lump sum's account part, resolved once per run into the run context: its
 * stored account id first, else the one name match. The year logic reads only `RunLumpSum`.
 */
import type {
  AccountKey,
  IndividualAccountInput,
} from "../accounts/account-balances.types";
import { accountIdKeyOf, hasRealAccount } from "../accounts/account-part";
import { moneyParent } from "../../config/account-types";
import { taxTypeOnSide } from "../../config/tax-treatment-buckets";
import { declareOpeningParts } from "./opening-state";
import type {
  LumpSum,
  UnresolvedLumpSum,
  UnresolvedLumpSumReason,
} from "./types/year-overrides";
import type { ProjectionInput } from "./types/projection-result";

/** Where a lump sum lands: the one part its target picks, by key; no single
 *  part (shared by balance within its parent, J15), and why; or no account
 *  named (the first part). */
export type LumpSumTarget =
  | { kind: "part"; key: AccountKey }
  | { kind: "unresolved"; reason: UnresolvedLumpSumReason }
  | { kind: "unnamed" };

/** A lump sum as the year logic reads it: its target resolved, its account
 *  name, owner name and ids left out. */
export type RunLumpSum = Omit<
  LumpSum,
  | "targetAccountName"
  | "targetOwnerName"
  | "targetPerformanceAccountId"
  | "targetOwnerPersonId"
> & { target: LumpSumTarget };

/** Each of a run's lump sums' targets, by the lump sum (as its overrides
 *  hold it): run-scoped, never stored or echoed in the result. */
export type LumpSumTargets = ReadonlyMap<LumpSum, LumpSumTarget>;

/** The parts of a lump sum's category, tax type (its side) and parent: a lump
 *  sum is its parent's money (unset: Retirement's, `moneyParent`). */
function partsOf(
  ls: Pick<LumpSum, "targetAccount" | "taxType" | "targetParentCategory">,
  parts: readonly IndividualAccountInput[],
): IndividualAccountInput[] {
  const taxType = taxTypeOnSide(ls.targetAccount, ls.taxType);
  const parent = moneyParent(ls.targetParentCategory);
  return parts.filter(
    (ia) =>
      ia.category === ls.targetAccount &&
      ia.taxType === taxType &&
      moneyParent(ia.parentCategory) === parent,
  );
}

/** @internal A lump sum's target among `parts`: its stored account, else (no
 *  id, or an absent one, as a restore that skipped the ladder) its name. */
export function lumpSumTargetOf(
  ls: LumpSum,
  parts: readonly IndividualAccountInput[],
): LumpSumTarget {
  const own = partsOf(ls, parts);
  const id = ls.targetPerformanceAccountId;
  if (id != null) return storedTarget(ls, id, own);
  if (!ls.targetAccountName) return { kind: "unnamed" };
  return namedTarget(ls, own);
}

/** The stored account's part of the lump sum's tax type, its owner's (none
 *  stored: joint); no such part is unresolved, never a name match. */
function storedTarget(
  ls: LumpSum,
  performanceAccountId: number,
  own: readonly IndividualAccountInput[],
): LumpSumTarget {
  const key = accountIdKeyOf({
    performanceAccountId,
    category: ls.targetAccount,
    taxType: taxTypeOnSide(ls.targetAccount, ls.taxType),
    ownerPersonId: ls.targetOwnerPersonId ?? null,
  });
  return own.some((ia) => accountIdKeyOf(ia) === key)
    ? { kind: "part", key }
    : { kind: "unresolved", reason: "accountGone" };
}

/** The one part a name picks (its owner name's parts, when it has any);
 *  several or none is unresolved. An unlinked account's part is its row's. */
function namedTarget(
  ls: LumpSum,
  own: readonly IndividualAccountInput[],
): LumpSumTarget {
  const named = own.filter((ia) => ia.name === ls.targetAccountName);
  const owned = named.filter((ia) => ia.ownerName === ls.targetOwnerName);
  const picked = ls.targetOwnerName && owned.length > 0 ? owned : named;
  if (picked.length === 1)
    return { kind: "part", key: accountIdKeyOf(picked[0]!) };
  return {
    kind: "unresolved",
    reason: picked.length > 1 ? "nameMatchesSeveral" : "nameMatchesNone",
  };
}

/** A run's lump sums resolved: the parts they resolve over (declared; none
 *  without a real account), each one's target, those that pick no single
 *  part (none without parts), and each year's from both phases' lists. */
export type ResolvedLumpSums = {
  parts: readonly IndividualAccountInput[];
  targets: LumpSumTargets;
  unresolved: UnresolvedLumpSum[];
  byYear: LumpSumsByYear;
};

/** Each year's lump sums: the accumulation list's, then the decumulation
 *  list's, in saved order. A year applies them whatever its phase. */
export type LumpSumsByYear = ReadonlyMap<number, readonly LumpSum[]>;

/** Resolves every lump sum of the run's overrides, both phases. */
export function resolveLumpSums(input: ProjectionInput): ResolvedLumpSums {
  const years = [
    ...input.accumulationOverrides,
    ...input.decumulationOverrides,
  ].flatMap((o) => (o.lumpSums ?? []).map((ls) => ({ year: o.year, ls })));
  const byYear = new Map<number, LumpSum[]>();
  for (const { year, ls } of years)
    byYear.set(year, [...(byYear.get(year) ?? []), ls]);
  const declared =
    years.length > 0
      ? declareOpeningParts(input.individualAccounts, input)
      : [];
  const parts = declared.some(hasRealAccount) ? declared : [];
  const targets = new Map(
    years.map(({ ls }) => [ls, lumpSumTargetOf(ls, parts)]),
  );
  const unresolved = years.flatMap(({ year, ls }) => {
    const target = targets.get(ls)!;
    return target.kind === "unresolved" && parts.length > 0
      ? [unresolvedLumpSum(year, ls, target.reason)]
      : [];
  });
  return { parts, targets, unresolved, byYear };
}

/** The fact a lump sum that picks no single part states: where it is shared
 *  (`partsOf`) and the name and label it was saved with. */
function unresolvedLumpSum(
  year: number,
  ls: LumpSum,
  reason: UnresolvedLumpSumReason,
): UnresolvedLumpSum {
  const { targetAccountName, label } = ls;
  return {
    year,
    category: ls.targetAccount,
    taxType: taxTypeOnSide(ls.targetAccount, ls.taxType),
    parentCategory: moneyParent(ls.targetParentCategory),
    amount: ls.amount,
    reason,
    ...(targetAccountName ? { targetAccountName } : {}),
    ...(label ? { label } : {}),
  };
}

/** The year's lump sums as the year logic reads them: each with its target
 *  and without its names and ids; one with no target throws. */
export function runLumpSums(
  lumpSums: readonly LumpSum[],
  targets: LumpSumTargets,
): RunLumpSum[] {
  return lumpSums.map((ls) => {
    const target = targets.get(ls);
    if (!target)
      throw new Error("A lump sum reached the year logic with no target");
    const { amount, targetAccount, taxType, targetParentCategory, label } = ls;
    return {
      amount,
      targetAccount,
      taxType,
      targetParentCategory,
      label,
      target,
    };
  });
}

/** A lump sum's parts of its category, tax type and parent (`partsOf`): its
 *  target's part; unresolved, all of them, shared by balance; unnamed, the
 *  first. Throws when its parent holds none (the opening parts declare one). */
export function lumpSumParts(
  ls: RunLumpSum,
  parts: readonly IndividualAccountInput[],
): IndividualAccountInput[] {
  const own = partsOf(ls, parts);
  if (own.length === 0)
    throw new Error("A lump sum has no part of its own parent to land in");
  const { target } = ls;
  if (target.kind === "unnamed") return own.slice(0, 1);
  if (target.kind === "unresolved") return own;
  const part = own.find((ia) => accountIdKeyOf(ia) === target.key);
  if (!part) throw new Error("A lump sum's part is not among the run's parts");
  return [part];
}
