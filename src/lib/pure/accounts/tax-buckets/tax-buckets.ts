/**
 * Portfolio snapshot → tax buckets: the one implementation the Retirement engine and the
 * Tax Buckets tool share.
 */
import type {
  TaxBuckets,
  AccountBalances,
} from "@/lib/pure/accounts/account-balances.types";
import type { AccountCategory } from "@/lib/config/account-types";
import type { StoredAccountType } from "@/lib/config/account-types.types";
import {
  isRetirementParent,
  isKnownCategory,
  PARENT_CATEGORY_VALUES,
} from "@/lib/config/account-types";
import {
  openingTotals,
  type OpeningMoney,
} from "@/lib/pure/accounts/opening-totals";
import { accountDisplayName } from "@/lib/utils/account-name";
import { resolveOwner } from "@/lib/utils/resolve-owner";
import type { PortfolioTaxType } from "@/lib/config/enum-values";
import { bookedTaxType } from "@/lib/config/tax-treatment-buckets";
import { roundToCents, sumBy, safeDivide } from "@/lib/utils/math";
import { rowBasisOf } from "@/lib/pure/accounts/tax-buckets/row-basis";
import { entryKeyOf } from "@/lib/pure/accounts/account-part";
import { withRowCategories } from "@/lib/pure/accounts/tax-buckets/snapshot-row-category";
import { JOINT_OWNER_LABEL } from "@/lib/config/display-labels/owners";

/** parentCategory values the projection engine includes in starting balances. */
const ENGINE_CATEGORIES = new Set<string>(PARENT_CATEGORY_VALUES);

/** A snapshot row the projection counts: one with such a parent, or none. */
export function isProjectedRow(row: { parentCategory: string | null }) {
  return !row.parentCategory || ENGINE_CATEGORIES.has(row.parentCategory);
}

/** The projected rows (`isProjectedRow`) with their categories, split by
 *  whether this version knows the category: the projection and Tax Buckets
 *  leave the `unknown` ones out (`unknownTypeRows` names them). */
export function projectedRowsByType<R extends TaxBucketSnapshotAccount>(
  rows: readonly R[],
) {
  const known: { row: R; category: AccountCategory }[] = [];
  const unknown: { row: R; category: StoredAccountType }[] = [];
  for (const { row, category } of withRowCategories(rows)) {
    if (!isProjectedRow(row)) continue;
    if (isKnownCategory(category)) known.push({ row, category });
    else unknown.push({ row, category });
  }
  return { known, unknown };
}

/** One portfolio snapshot row, as the loader reads it. */
export type TaxBucketSnapshotAccount = {
  /** The row's own id (`portfolio_accounts.id`), unique within a snapshot. */
  portfolioAccountId: number;
  institution: string;
  taxType: string;
  accountType: StoredAccountType;
  subType: string | null;
  label: string | null;
  parentCategory: string | null;
  amount: number;
  ownerPersonId: number | null;
  performanceAccountId: number | null;
  displayName: string | null;
  accountLabel: string | null;
};

type TaxBucketPerfAccount = {
  id: number;
  isActive: boolean;
  accountType: string;
  costBasis: string | null;
};

/** Per-account-part rollup that lets the Tax Buckets tool attach `rothBasis` rows
 *  and early-access flags to balances. Same key as `accountBreakdownByCategory`
 *  and the engine (`entryKeyOf`). */
type AccountRollupEntry = {
  name: string;
  /** Null for snapshot rows with no performance account. */
  performanceAccountId: number | null;
  ownerPersonId: number | null;
  /** The row's booked tax type (`bookedTaxType`). */
  taxType: PortfolioTaxType;
  category: string;
  amount: number;
  /** The snapshot rows this entry holds (`portfolio_accounts.id`). */
  portfolioAccountIds: number[];
  /** Cost basis, as on `AccountBreakdownEntry`: the rows' known share. */
  costBasis?: number;
};

type AccountBreakdownEntry = {
  name: string;
  amount: number;
  /** The rows' booked tax type (`bookedTaxType`). */
  taxType: PortfolioTaxType;
  ownerName?: string;
  ownerPersonId?: number;
  accountType?: string;
  parentCategory?: string;
  /** Cost basis (brokerage-type accounts): this entry's rows' share of
   *  their performance accounts' `cost_basis`. */
  costBasis?: number;
  /** The performance accounts this entry's rows belong to. */
  performanceAccountIds?: number[];
  /** The snapshot rows this entry holds (`portfolio_accounts.id`). */
  portfolioAccountIds: number[];
};

/** Whose money a share is: a person's id, or "joint" while there are no
 *  people to share a joint account. */
type OwnerKey = number | "joint";

/** Each owner's share of every category's balance, and `_overall`. */
type OwnershipByPerson = Partial<Record<OwnerKey, Record<string, number>>>;

export type TaxBucketBreakdown = {
  portfolioByTaxType: TaxBuckets;
  portfolioByTaxTypeByParentCat: Record<string, TaxBuckets>;
  portfolioByAccount: AccountBalances;
  portfolioTotal: number;
  accountOwnersByCategory: Record<string, string>;
  ownershipByPerson: OwnershipByPerson;
  accountBreakdownByCategory: Record<string, AccountBreakdownEntry[]>;
  accountRollup: AccountRollupEntry[];
};

/**
 * A snapshot as tax buckets, per-account balances and per-person ownership fractions.
 * `perfAccounts` (filtered `isActive`) supplies the brokerage bucket's cost basis.
 */
export function computeTaxBucketBreakdown(
  snapshotData: { accounts: TaxBucketSnapshotAccount[] } | null,
  people: { id: number; name: string }[],
  perfAccounts: TaxBucketPerfAccount[],
): TaxBucketBreakdown {
  // Each row's money, as the engine's opening totals read its parts.
  const money: OpeningMoney[] = [];
  const moneyByParent = new Map<string, OpeningMoney[]>();
  const personNameById = new Map(people.map((p) => [p.id, p.name]));
  const accountOwnerSets: Record<string, Map<OwnerKey, string>> = {};
  const balanceByPersonByCategory = new Map<OwnerKey, Record<string, number>>();
  const addOwner = (category: string, key: OwnerKey, label: string) => {
    if (!accountOwnerSets[category]) accountOwnerSets[category] = new Map();
    accountOwnerSets[category].set(key, label);
  };
  const addBalance = (key: OwnerKey, category: string, amount: number) => {
    const balances = balanceByPersonByCategory.get(key) ?? {};
    balances[category] = (balances[category] ?? 0) + amount;
    balanceByPersonByCategory.set(key, balances);
  };
  const accountBreakdownByCategory: Record<string, AccountBreakdownEntry[]> =
    {};
  const rollupByKey = new Map<string, AccountRollupEntry>();

  if (snapshotData) {
    const { known } = projectedRowsByType(snapshotData.accounts);
    const rowBasis = rowBasisOf(known, perfAccounts);

    for (const { row, category: cat } of known) {
      const key = bookedTaxType(cat, row.taxType);
      const a = { ...row, taxType: key };
      const knownBasis = rowBasis({ row: a, category: cat });
      const basis = knownBasis ?? 0;
      const owner = resolveOwner(a.ownerPersonId, personNameById);
      const ownerName = owner.kind === "person" ? owner.name : undefined;
      const displayName = accountDisplayName(a, ownerName);
      const pCat = a.parentCategory ?? "Retirement";
      const rowMoney: OpeningMoney = {
        category: cat,
        taxType: key,
        startingBalance: a.amount,
        ...(knownBasis != null ? { startingBasis: knownBasis } : {}),
      };
      money.push(rowMoney);
      const parentMoney = moneyByParent.get(pCat);
      if (parentMoney) parentMoney.push(rowMoney);
      else moneyByParent.set(pCat, [rowMoney]);

      if (owner.kind === "person") {
        addOwner(cat, owner.id, owner.name);
        addBalance(owner.id, cat, a.amount);
      } else {
        // Joint account — attribute to all people equally for ownership fractions
        addOwner(cat, "joint", JOINT_OWNER_LABEL);
        // No people yet: it's still the household's money, held under
        // "joint" so it stays in the totals.
        const sharers: OwnerKey[] =
          personNameById.size > 0
            ? Array.from(personNameById.keys())
            : ["joint"];
        for (const key of sharers) {
          addBalance(key, cat, a.amount / sharers.length);
        }
      }

      mergeRowIntoEntries(
        a,
        {
          category: cat,
          displayName,
          ownerName,
          isRetirement: isRetirementParent(pCat),
          knownBasis,
          basis,
        },
        accountBreakdownByCategory,
        rollupByKey,
      );
    }
  }

  const accountOwnersByCategory: Record<string, string> = {};
  for (const [cat, owners] of Object.entries(accountOwnerSets)) {
    accountOwnersByCategory[cat] = Array.from(owners.values()).join(" + ");
  }
  const totalByCategory: Record<string, number> = {};
  for (const personBalances of balanceByPersonByCategory.values()) {
    for (const [cat, amount] of Object.entries(personBalances)) {
      totalByCategory[cat] = (totalByCategory[cat] ?? 0) + amount;
    }
  }
  const portfolioTotal = sumBy(Object.values(totalByCategory), (v) => v);
  const ownershipByPerson: OwnershipByPerson = {};
  for (const [key, personBalances] of balanceByPersonByCategory) {
    const shares: Record<string, number> = {};
    ownershipByPerson[key] = shares;
    let personTotal = 0;
    for (const [cat, amount] of Object.entries(personBalances)) {
      const catTotal = totalByCategory[cat] ?? 1;
      shares[cat] = safeDivide(amount, catTotal, 0);
      personTotal += amount;
    }
    shares._overall = safeDivide(personTotal, portfolioTotal, 0);
  }

  const { balances: portfolioByTaxType, accountBalance: portfolioByAccount } =
    openingTotals(money);
  const portfolioByTaxTypeByParentCat = Object.fromEntries(
    [...moneyByParent].map(([parent, own]) => [
      parent,
      openingTotals(own).balances,
    ]),
  );

  return {
    portfolioByTaxType,
    portfolioByTaxTypeByParentCat,
    portfolioByAccount,
    portfolioTotal,
    accountOwnersByCategory,
    ownershipByPerson,
    accountBreakdownByCategory,
    accountRollup: Array.from(rollupByKey.values()),
  };
}

/** Merges one snapshot row into its breakdown entry and, for Retirement money, its
 *  rollup entry: rows with one engine key (`entryKeyOf`) are one entry. */
function mergeRowIntoEntries(
  a: TaxBucketSnapshotAccount & { taxType: PortfolioTaxType },
  facts: {
    category: AccountCategory;
    displayName: string;
    ownerName: string | undefined;
    /** The row's parent category (Retirement when unset) is Retirement. */
    isRetirement: boolean;
    knownBasis: number | null;
    basis: number;
  },
  accountBreakdownByCategory: Record<string, AccountBreakdownEntry[]>,
  rollupByKey: Map<string, AccountRollupEntry>,
): void {
  const { category, displayName, ownerName, isRetirement, knownBasis, basis } =
    facts;
  const entries = (accountBreakdownByCategory[category] ??= []);
  // By id and owner, never by name: a row joins its performance account's
  // part; a row with none is its own part (`row:`).
  const key = entryKeyOf({
    ...a,
    category,
    portfolioAccountIds: [a.portfolioAccountId],
  });
  const existing = entries.find(
    (e) =>
      entryKeyOf({
        ...e,
        category,
        performanceAccountId: e.performanceAccountIds?.[0],
      }) === key,
  );
  if (existing) {
    existing.amount += a.amount;
    existing.portfolioAccountIds.push(a.portfolioAccountId);
    if (
      a.performanceAccountId != null &&
      !existing.performanceAccountIds?.includes(a.performanceAccountId)
    )
      existing.performanceAccountIds = [
        ...(existing.performanceAccountIds ?? []),
        a.performanceAccountId,
      ];
    if (knownBasis != null)
      existing.costBasis = roundToCents((existing.costBasis ?? 0) + basis);
  } else {
    entries.push({
      name: displayName,
      amount: a.amount,
      taxType: a.taxType,
      ownerName,
      ownerPersonId: a.ownerPersonId ?? undefined,
      accountType: category,
      parentCategory: a.parentCategory ?? undefined,
      ...(knownBasis != null ? { costBasis: basis } : {}),
      ...(a.performanceAccountId != null
        ? { performanceAccountIds: [a.performanceAccountId] }
        : {}),
      portfolioAccountIds: [a.portfolioAccountId],
    });
  }

  // Retirement-only: early-access rules don't apply to Portfolio brokerage, and
  // the "at retirement" join on this key excludes it too.
  if (isRetirement) {
    const rollupExisting = rollupByKey.get(key);
    if (rollupExisting) {
      rollupExisting.amount += a.amount;
      rollupExisting.portfolioAccountIds.push(a.portfolioAccountId);
      if (knownBasis != null)
        rollupExisting.costBasis =
          rollupExisting.costBasis == null
            ? knownBasis
            : roundToCents(rollupExisting.costBasis + knownBasis);
    } else {
      rollupByKey.set(key, {
        name: displayName,
        performanceAccountId: a.performanceAccountId,
        ownerPersonId: a.ownerPersonId,
        taxType: a.taxType,
        category,
        amount: a.amount,
        portfolioAccountIds: [a.portfolioAccountId],
        ...(knownBasis != null ? { costBasis: knownBasis } : {}),
      });
    }
  }
}

/** The setup note for snapshot rows with no performance account: each is a
 *  part of its own (`row:`), never joined to another row by its name. */
export function unlinkedRowsWarning(
  accountBreakdownByCategory: Record<string, AccountBreakdownEntry[]>,
): string[] {
  const count = Object.values(accountBreakdownByCategory)
    .flat()
    .filter((e) => e.performanceAccountIds == null).length;
  if (count === 0) return [];
  return [
    count === 1
      ? "1 snapshot row isn't linked to an account on the Performance page, so the projection counts it as an account of its own. Link it to its account to keep that account's rows together."
      : `${count} snapshot rows aren't linked to an account on the Performance page, so the projection counts each as an account of its own. Link each to its account to keep an account's rows together.`,
  ];
}
