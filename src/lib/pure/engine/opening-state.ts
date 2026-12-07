/**
 * The ledger's opening state: every account part a flow can target is
 * declared before the first year, so no flow meets money with no part to
 * land on. A run with no real account starts from its synthetic parts.
 */
import {
  categoriesWithIrsLimit,
  getAccountTypeConfig,
  getDisplayConfig,
  getAllCategories,
  isOverflowTarget,
  isPreTaxType,
  isRetirementMoney,
  moneyParent,
  overflowTargetCategory,
} from "../../config/account-types";
import {
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
  PROJECTED_RETIREMENT_BROKERAGE_LABEL,
} from "../../config/display-labels";
import {
  SPLIT_TAX_TYPES,
  taxTypeOnSide,
} from "../../config/tax-treatment-buckets";
import { accountIdKeyOf, hasRealAccount } from "../accounts/account-part";
import {
  isPortfolioBrokerage,
  isRetirementBrokerage,
} from "../accounts/brokerage-ramp";
import { specParts } from "./individual-accounts/spec-accounts";
import type { IndividualAccountInput } from "../accounts/account-balances.types";
import type { ProjectionInput } from "./types/projection-result";
import type { ContributionSpec } from "./types/contribution-spec";

/** The engine input's flows that can reach a slice no part covers. */
export type OpeningFlows = Pick<
  ProjectionInput,
  | "accumulationDefaults"
  | "accumulationOverrides"
  | "decumulationOverrides"
  | "contributionSpecs"
  | "baseYearContributions"
  | "profileSwitches"
  | "employerMatchRateByCategory"
  | "baseYearEmployerMatch"
  | "employerMatchByParentCat"
  | "brokerageContributionRamp"
>;

/** A slice of money: its category, tax type and parent (whose money it is). */
type Slice = Pick<
  IndividualAccountInput,
  "category" | "taxType" | "parentCategory"
>;

/** Held and spec parts (none real: the synthetic run's parts as given), then
 *  their projected parts (`withProjectedParts`). Throws on a mixed run
 *  (`refuseMixedRun`) or a shared key. */
export function declareOpeningParts(
  held: readonly IndividualAccountInput[],
  flows: OpeningFlows,
): IndividualAccountInput[] {
  const parts = withSpecParts(
    held.filter((ia) => ia.origin !== "synthetic"),
    flows,
  );
  if (!parts.some(hasRealAccount)) return withProjectedParts([...held], flows);
  refuseMixedRun(held, flows);
  return withProjectedParts(parts, flows);
}

/** The parts, projected parts for a missing Retirement brokerage, a missing
 *  Portfolio brokerage (for the ramp, Portfolio overflow or a Portfolio
 *  Traditional part's RMD) and each untaken slice, then $0 sibling tax parts. */
function withProjectedParts(
  parts: IndividualAccountInput[],
  flows: OpeningFlows,
): IndividualAccountInput[] {
  const overflowCategory = overflowTargetCategory();
  if (
    !parts.some((ia) => isRetirementBrokerage(ia.category, ia.parentCategory))
  )
    parts.push(
      projectedPart({
        category: overflowCategory,
        taxType: getAccountTypeConfig(overflowCategory).taxBucketKey,
        parentCategory: PERF_CATEGORY_RETIREMENT,
      }),
    );
  for (const slice of lumpSumSlices(flows))
    if (!parts.some((ia) => takesSlice(ia, slice)))
      parts.push(projectedPart(slice));
  if (
    portfolioBrokerageReasons(flows, parts).some(Boolean) &&
    !parts.some((ia) => isPortfolioBrokerage(ia.category, ia.parentCategory))
  )
    parts.push(
      projectedPart({
        category: overflowCategory,
        taxType: getAccountTypeConfig(overflowCategory).taxBucketKey,
        parentCategory: PERF_CATEGORY_PORTFOLIO,
      }),
    );
  for (const slice of [...unclaimedSlices(flows), ...matchSlices(flows)])
    if (!parts.some((ia) => takesSlice(ia, slice)))
      parts.push(projectedPart(slice));
  return refuseSharedKeys(withOtherTaxParts(parts));
}

/** The flows that name contribution specs. */
type SpecFlows = Pick<OpeningFlows, "contributionSpecs" | "profileSwitches">;

/** Every stretch's contribution specs: the opening profile's, each switch's. */
const stretchSpecs = (flows: SpecFlows) => [
  ...(flows.contributionSpecs ?? []),
  ...(flows.profileSwitches ?? []).flatMap((s) => s.contributionSpecs),
];

/** Each spec's owners by contribution account: the people whose parts it
 *  pays (`specParts`), sorted; none for a joint part or the synthetic pot;
 *  null for an account whose stretches pay different owners. */
export function specOwners(
  held: readonly IndividualAccountInput[],
  flows: SpecFlows,
): Map<number, number[] | null> {
  const parts = withOtherTaxParts(
    withSpecParts(
      held.filter((ia) => ia.origin !== "synthetic"),
      flows,
    ),
  );
  const ownersOf = (spec: ContributionSpec) =>
    spec.account.kind === "synthetic"
      ? []
      : [
          ...new Set(
            specParts(spec, parts).flatMap((p) =>
              p.ownerPersonId != null ? [p.ownerPersonId] : [],
            ),
          ),
        ].sort((a, b) => a - b);
  const owners = new Map<number, number[] | null>();
  for (const spec of stretchSpecs(flows)) {
    const id = spec.contributionAccountId;
    const these = ownersOf(spec);
    const seen = owners.get(id);
    owners.set(
      id,
      seen === undefined || seen?.join() === these.join() ? these : null,
    );
  }
  return owners;
}

/** The parts, then each spec's own part where its account has none of its
 *  key (`specParts`; the siblings the last step declares count). Simple's
 *  specs pay the synthetic pot, which has no real account. */
function withSpecParts(
  parts: IndividualAccountInput[],
  flows: SpecFlows,
): IndividualAccountInput[] {
  for (const spec of stretchSpecs(flows)) {
    if (spec.account.kind === "synthetic") continue;
    const known = withOtherTaxParts([...parts]);
    for (const part of specParts(spec, known))
      if (!known.includes(part)) parts.push(part);
  }
  return parts;
}

/** A run with real accounts holds no synthetic money and no spec paying the
 *  synthetic pot: either would sit beside the real accounts. */
function refuseMixedRun(
  held: readonly IndividualAccountInput[],
  flows: OpeningFlows,
): void {
  const money = held.find(
    (ia) =>
      ia.origin === "synthetic" &&
      (ia.startingBalance !== 0 || Boolean(ia.startingBasis)),
  );
  if (money) throw new Error("A synthetic part holds money beside accounts");
  if (stretchSpecs(flows).some((s) => s.account.kind === "synthetic"))
    throw new Error("A spec pays the synthetic pot beside real accounts");
}

/** Each part its own key: two parts with one key would share one balance in
 *  the ledger, the second overwriting the first. */
function refuseSharedKeys(
  parts: IndividualAccountInput[],
): IndividualAccountInput[] {
  const keys = new Set<string>();
  for (const ia of parts) {
    const key = accountIdKeyOf(ia);
    if (keys.has(key))
      throw new Error(
        `Two account parts have one key (${key}): "${ia.name}" and another`,
      );
    keys.add(key);
  }
  return parts;
}

/** A stated amount above $0 (an absent one is none). */
const positive = (v: number | undefined) => v != null && v > 0;

/** Each reason money reaches a Portfolio brokerage: the ramp (`rampBrokerages`); a Portfolio
 *  spec in a category with an IRS limit, whose money over a limit or cap overflows; and a
 *  Portfolio Traditional part, whose RMD's net is reinvested there. */
function portfolioBrokerageReasons(
  flows: OpeningFlows,
  parts: readonly IndividualAccountInput[],
): boolean[] {
  const limited = new Set(categoriesWithIrsLimit());
  return [
    positive(flows.brokerageContributionRamp),
    stretchSpecs(flows).some(
      (s) => limited.has(s.category) && !isRetirementMoney(s.parentCategory),
    ),
    parts.some(
      (ia) => isPreTaxType(ia.taxType) && !isRetirementMoney(ia.parentCategory),
    ),
  ];
}

/**
 * Where money no spec claims can land, as Retirement money: each category a
 * stretch's specs or year 0's amounts fill, in any stretch, and each one
 * routing fills when a stretch saves with no specs.
 */
function unclaimedSlices(flows: OpeningFlows): Slice[] {
  const opening = {
    contributionSpecs: flows.contributionSpecs ?? [],
    contributionRate: flows.accumulationDefaults.contributionRate,
    baseYearContributions: flows.baseYearContributions,
  };
  const stretches = [opening, ...(flows.profileSwitches ?? [])];
  const routings = [flows.accumulationDefaults, ...flows.accumulationOverrides];
  const rated = flows.accumulationOverrides.some((o) =>
    positive(o.contributionRate),
  );
  const routes = stretches.some(
    (s) =>
      s.contributionSpecs.length === 0 &&
      (rated ||
        s.contributionRate > 0 ||
        Object.values(s.baseYearContributions ?? {}).some((v) => v > 0)),
  );
  const categories = getAllCategories().filter(
    (c) =>
      isOverflowTarget(c) ||
      (routes &&
        routings.some(
          (r) => r.accountOrder?.includes(c) || positive(r.accountSplits?.[c]),
        )) ||
      stretches.some(
        (s) =>
          positive(s.baseYearContributions?.[c]) ||
          s.contributionSpecs.some((spec) => spec.category === c),
      ),
  );
  return categories.map((category) => ({
    category,
    taxType: taxTypeOnSide(category, "traditional"),
    parentCategory: PERF_CATEGORY_RETIREMENT,
  }));
}

/**
 * Where an employer match lands, in any stretch, specs or not: its category's
 * Traditional side per parent it names; naming none, Retirement's.
 */
function matchSlices(flows: OpeningFlows): Slice[] {
  const stretches = [flows, ...(flows.profileSwitches ?? [])];
  return stretches.flatMap((s) =>
    getAllCategories()
      .filter(
        (c) =>
          s.employerMatchRateByCategory[c] > 0 ||
          positive(s.baseYearEmployerMatch?.[c]),
      )
      .flatMap((category): Slice[] => {
        const parents = [
          ...(s.employerMatchByParentCat?.get(category) ?? []),
        ].filter(([, amount]) => amount > 0);
        const slice = (parentCategory: string) => ({
          category,
          taxType: taxTypeOnSide(category, "traditional"),
          parentCategory,
        });
        return parents.length > 0
          ? parents.map(([parent]) => slice(parent))
          : [slice(PERF_CATEGORY_RETIREMENT)];
      }),
  );
}

/** Each lump sum's slice, in either phase; an unset parent is Retirement's. */
function lumpSumSlices(flows: OpeningFlows): Slice[] {
  const overrides = [
    ...flows.accumulationOverrides,
    ...flows.decumulationOverrides,
  ];
  return overrides.flatMap(({ lumpSums }) =>
    (lumpSums ?? []).map((ls) => ({
      category: ls.targetAccount,
      taxType: taxTypeOnSide(ls.targetAccount, ls.taxType),
      parentCategory: ls.targetParentCategory ?? PERF_CATEGORY_RETIREMENT,
    })),
  );
}

/** A part takes a slice's money: its category and money parent, and its tax
 *  type or (a Roth-capable account) its other tax part, declared beside it. */
function takesSlice(ia: IndividualAccountInput, slice: Slice): boolean {
  if (ia.category !== slice.category) return false;
  if (moneyParent(ia.parentCategory) !== moneyParent(slice.parentCategory))
    return false;
  if (ia.taxType === slice.taxType) return true;
  return (
    getAccountTypeConfig(ia.category).supportsRothSplit &&
    SPLIT_TAX_TYPES.includes(ia.taxType) &&
    SPLIT_TAX_TYPES.includes(slice.taxType)
  );
}

/** The engine's own $0 part of a slice no account holds: no owner, shown once
 *  it holds money, named by its parent and category. */
function projectedPart(slice: Slice): IndividualAccountInput {
  const { category, parentCategory } = slice;
  const name = isRetirementBrokerage(category, parentCategory)
    ? PROJECTED_RETIREMENT_BROKERAGE_LABEL
    : `${parentCategory} ${getDisplayConfig(category).displayLabel} (projected)`;
  return {
    name,
    category,
    taxType: slice.taxType,
    startingBalance: 0,
    startingBasis: 0,
    parentCategory,
    origin: "projected",
  };
}

/** The parts, then each Roth-capable part's missing tax part, per owner, at
 *  $0, with the part's origin (a held part's is "declared"). */
function withOtherTaxParts(
  parts: IndividualAccountInput[],
): IndividualAccountInput[] {
  const keys = new Set(parts.map((ia) => accountIdKeyOf(ia)));
  for (const ia of [...parts]) {
    if (!getAccountTypeConfig(ia.category).supportsRothSplit) continue;
    if (!SPLIT_TAX_TYPES.includes(ia.taxType)) continue;
    // The account's facts; the part's money, basis and RMD target stay with it.
    const {
      startingBasis: _basis,
      rothBasisMeta: _rothBasis,
      rmdExcessTarget: _target,
      ...facts
    } = ia;
    for (const taxType of SPLIT_TAX_TYPES) {
      const part = {
        ...facts,
        taxType,
        startingBalance: 0,
        origin: ia.origin ?? ("declared" as const),
      };
      const key = accountIdKeyOf(part);
      if (keys.has(key)) continue;
      keys.add(key);
      parts.push(part);
    }
  }
  return parts;
}
