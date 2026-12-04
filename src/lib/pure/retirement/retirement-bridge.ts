/**
 * The bridge to penalty-free money: the first retirement years while some is locked (59½, Roth
 * ordering, Rule of 55) or the 59½ year is charged, read from the engine's fixed-return
 * projection (RULES §Single Computation Path); callers label it "at assumed returns".
 */
import { strategySpending } from "@/lib/pure/retirement/strategy-spending";
import {
  hasEarlyAccessRule,
  isRetirementMoney,
  isTaxableCategory,
  isTaxFreeBucket,
} from "@/lib/config/account-types";
import type {
  EngineDecumulationYear,
  EngineYearProjection,
} from "@/lib/pure/engine/types/index";
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";
import { roundToCents, sumBy } from "@/lib/utils/math";

/** Where penalty-free money at the start of the bridge sits. */
type BridgeSourceKind =
  "brokerage" | "roth" | "workplacePlan" | "traditionalIra" | "other";

export type BridgeYear = {
  year: number;
  age: number;
  /** Spending to cover after Social Security, after tax. */
  need: number;
  ssIncome: number;
  /** How much of `need` the withdrawals delivered. */
  covered: number;
  /** The engine's material-shortfall verdict. */
  short: boolean;
  /** Why it was short: money locked by early-withdrawal rules, Portfolio
   *  money left out of retirement spending, or simply out of money. */
  cause: "locked" | "portfolioExcluded" | "outOfMoney" | null;
};

export type RetirementBridge =
  /** Per-account eligibility wasn't in the projection (an older cached
   *  result, or no tracked accounts): nothing to say. */
  | { status: "unknown" }
  /** Retirement starts with nothing locked and no 59½-year charge. */
  | { status: "nothingLocked"; year: number; age: number }
  | {
      status: "bridge";
      firstYear: number;
      lastYear: number;
      startAge: number;
      endAge: number;
      years: BridgeYear[];
      /** Penalty-free money at the start of the bridge, by where it sits. */
      sources: { kind: BridgeSourceKind; amount: number }[];
      /** HSA money — usable penalty-free only for medical costs through the year of 65,
       *  never counted above. */
      hsa: number;
      /** When each person's locked money unlocks (the year after their
       *  last locked year). */
      unlocks: { name: string; year: number }[];
      /** The tightest point: penalty-free money left after the year's
       *  withdrawals, at its lowest across the bridge. */
      cushion: { amount: number; year: number } | null;
      /** Spending cut by the withdrawal strategy's guardrails during the
       *  bridge (the budget less what the strategy spent). */
      strategyCut: number;
      /** Early-withdrawal penalties paid during the bridge (accounts the
       *  household lets take penalized draws, and the 59½ year's months
       *  before it). */
      penaltyCost: number;
      /** Roth conversions happen during the bridge — not yet counted
       *  toward penalty-free money. */
      conversionsDuring: boolean;
      /** A Roth account's basis rests on a stale or seeded record — its
       *  penalty-free amount may be understated. */
      rothBasisUncertain: boolean;
      /** Retirement accounts (not brokerage or HSA) with no owner among the
       *  people: their eligibility can't be judged, so they count as unlocked. */
      unownedAccounts: string[];
    };

const isDecumulation = (y: EngineYearProjection): y is EngineDecumulationYear =>
  y.phase === "decumulation";

/** Retirement money the bridge reasons about: the retirement plan's own
 *  accounts (not Portfolio-parented savings), HSA set apart. */
function bridgeAccounts(y: EngineDecumulationYear) {
  return y.individualAccountBalances.filter((a) =>
    isRetirementMoney(a.parentCategory),
  );
}

function sourceKind(a: IndividualAccountYearBalance): BridgeSourceKind {
  if (isTaxableCategory(a.category)) return "brokerage";
  if (isTaxFreeBucket(a.taxType)) return "roth";
  if (hasEarlyAccessRule(a.category, "employer_plan")) return "workplacePlan";
  if (hasEarlyAccessRule(a.category, "ira_59_half")) return "traditionalIra";
  return "other";
}

/** HSA money is set apart: medical only through the year of its non-medical age. */
const isMedicalOnly = (a: IndividualAccountYearBalance) =>
  hasEarlyAccessRule(a.category, "hsa_non_medical");

/** No owner's age gates it: no owner, or the engine's `no_owner` verdict for
 *  an owner who isn't among the people. */
const noOwnerAge = (a: IndividualAccountYearBalance) =>
  a.ownerPersonId === undefined || a.draw?.reason?.kind === "no_owner";

const lockedFor = (a: IndividualAccountYearBalance) =>
  (a.draw?.penaltyExposedAmount ?? 0) > 0 &&
  a.draw?.allowPenalizedWithdrawals !== true;

/** A year still on the bridge: money locked, or a draw in the year 59½ falls
 *  that is charged for its months before 59½. */
const onBridge = (y: EngineDecumulationYear) =>
  (y.penaltyLockedStillExcluded ?? 0) > 0 ||
  bridgeAccounts(y).some(
    (a) =>
      a.draw?.reason?.kind === "age_59_half_this_year" &&
      a.draw.penalized !== undefined,
  );

export function retirementBridge(
  projection: readonly EngineYearProjection[],
): RetirementBridge {
  const decum = projection.filter(isDecumulation);
  const first = decum[0];
  if (!first || first.penaltyLockedStillExcluded === undefined)
    return { status: "unknown" };
  if (!onBridge(first))
    return { status: "nothingLocked", year: first.year, age: first.age };

  // The bridge: retirement years from the start while money is locked, or
  // the year 59½ falls in is charged.
  const bridge: EngineDecumulationYear[] = [];
  for (const y of decum) {
    if (!onBridge(y)) break;
    bridge.push(y);
  }
  const last = bridge[bridge.length - 1]!;

  const years: BridgeYear[] = bridge.map((y) => {
    const short = y.unmetNeedMaterial === true;
    return {
      year: y.year,
      age: y.age,
      need: y.afterTaxNeed,
      ssIncome: y.ssIncome,
      // Tax on Social Security can leave a small withdrawal delivering
      // nothing toward the need.
      covered: Math.max(0, Math.min(y.afterTaxNeed, y.deliveredAfterTax ?? 0)),
      short,
      cause: !short
        ? null
        : (y.penaltyAvoidedShortfall ?? 0) > 0
          ? "locked"
          : (y.nonRetirementShortfall ?? 0) > 0
            ? "portfolioExcluded"
            : "outOfMoney",
    };
  });

  const startAccounts = bridgeAccounts(first);
  const counted = startAccounts.filter((a) => !isMedicalOnly(a));
  const bySource = new Map<BridgeSourceKind, number>();
  for (const a of counted) {
    const free = a.draw?.penaltyFreeAmount ?? 0;
    if (free <= 0) continue;
    const kind = sourceKind(a);
    bySource.set(kind, (bySource.get(kind) ?? 0) + free);
  }

  // Each person's money unlocks the year after their last locked year.
  const lastLocked = new Map<string, number>();
  for (const y of bridge)
    for (const a of bridgeAccounts(y))
      if (!isMedicalOnly(a) && lockedFor(a) && a.ownerName)
        lastLocked.set(a.ownerName, y.year);
  const unlocks = Array.from(lastLocked, ([name, year]) => ({
    name,
    year: year + 1,
  })).sort((a, b) => a.year - b.year);

  // The tightest year: penalty-free money left after that year's draws.
  let cushion: { amount: number; year: number } | null = null;
  for (const y of bridge) {
    const left = sumBy(
      bridgeAccounts(y).filter((a) => !isMedicalOnly(a)),
      (a) =>
        Math.max(
          0,
          (a.draw?.penaltyFreeAmount ?? 0) - (a.draw?.withdrawal ?? 0),
        ),
    );
    if (!cushion || left < cushion.amount)
      cushion = { amount: roundToCents(left), year: y.year };
  }

  return {
    status: "bridge",
    firstYear: first.year,
    lastYear: last.year,
    startAge: first.age,
    endAge: last.age,
    years,
    sources: Array.from(bySource, ([kind, amount]) => ({
      kind,
      amount: roundToCents(amount),
    })).sort((a, b) => b.amount - a.amount),
    hsa: roundToCents(
      sumBy(startAccounts.filter(isMedicalOnly), (a) => a.balance),
    ),
    unlocks,
    cushion,
    strategyCut: roundToCents(
      sumBy(bridge, (y) =>
        Math.max(0, y.budgetOnlyExpenses - strategySpending(y)),
      ),
    ),
    penaltyCost: roundToCents(sumBy(bridge, (y) => y.penaltyCost ?? 0)),
    conversionsDuring: bridge.some((y) => y.rothConversionAmount > 0),
    rothBasisUncertain: counted.some(
      (a) => isTaxFreeBucket(a.taxType) && a.roth?.basisUncertain === true,
    ),
    unownedAccounts: counted
      .filter((a) => noOwnerAge(a) && !isTaxableCategory(a.category))
      .map((a) => a.name),
  };
}
