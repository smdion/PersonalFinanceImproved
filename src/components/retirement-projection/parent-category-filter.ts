/** A projection year narrowed to one parent category's accounts, and the row total the projection card shows for it. */
import type {
  EngineYearProjection,
  EngineAccumulationYear,
} from "@/lib/pure/engine/types";
import {
  getAllCategories,
  getAccountTypeConfig,
  ACCOUNT_TYPE_CONFIG,
  isTaxFreeBucket,
  isPreTaxType,
  tracksCostBasis,
} from "@/lib/config/account-types";
import { emptyTaxBucketMap } from "@/lib/config/tax-treatment-buckets";
import { roundToCents, safeDivide } from "@/lib/utils/math";
import { ownSaving } from "./own-saving";

// ---------------------------------------------------------------------------
// Year-level parentCategory filter (reused by both standalone and MC det memos)
// ---------------------------------------------------------------------------

type SliceTotal = EngineYearProjection["sliceTotals"][number];

/** What a projection-card row shows as its balance: the row's tax buckets,
 *  which a parent-filtered row (filterYearByParentCategory) scopes to that
 *  view. Not a retirement answer — those read `retirementBalance`. */
export function rowTotal(yearRow: {
  balanceByTaxType: {
    preTax: number;
    taxFree: number;
    hsa: number;
    afterTax: number;
  };
}): number {
  const b = yearRow.balanceByTaxType;
  return roundToCents(b.preTax + b.taxFree + b.hsa + b.afterTax);
}

/** A year narrowed to one parent category: its rows, and totals rebuilt from
 *  its slices. retirementBalance / allAccountsBalance stay as reported (they
 *  describe the plan, not the view). */
export function filterYearByParentCategory(
  yearRow: EngineYearProjection,
  parentCategory: string,
): EngineYearProjection {
  const filtered = yearRow.individualAccountBalances.filter(
    (ia) => ia.parentCategory === parentCategory,
  );
  const slices = yearRow.sliceTotals.filter(
    (slice) => slice.parentCategory === parentCategory,
  );
  const sum = (of: SliceTotal[], pick: (slice: SliceTotal) => number): number =>
    roundToCents(of.reduce((t, slice) => t + pick(slice), 0));
  const byTax = { ...emptyTaxBucketMap(), afterTaxBasis: 0 };
  for (const slice of slices) {
    if (isTaxFreeBucket(slice.taxType)) {
      byTax.taxFree += slice.balance;
    } else {
      const cfg =
        slice.category in ACCOUNT_TYPE_CONFIG
          ? ACCOUNT_TYPE_CONFIG[slice.category]
          : null;
      const bucket = cfg ? cfg.taxBucketKey : "preTax";
      if (bucket in byTax) {
        byTax[bucket as keyof typeof byTax] += slice.balance;
      } else {
        byTax.preTax += slice.balance;
      }
    }
  }
  const basisSlices = slices.filter((slice) => tracksCostBasis(slice.category));
  byTax.afterTaxBasis = sum(basisSlices, (slice) => slice.costBasis!);
  const byAccount = { ...yearRow.balanceByAccount };
  for (const cat of getAllCategories()) {
    const catSlices = slices.filter((slice) => slice.category === cat);
    const balanceOf = (of: SliceTotal[]) =>
      of.reduce((s, slice) => s + slice.balance, 0);
    const cfg = getAccountTypeConfig(cat);
    if (cfg.balanceStructure === "roth_traditional") {
      byAccount[cat] = {
        structure: "roth_traditional" as const,
        traditional: balanceOf(
          catSlices.filter((slice) => !isTaxFreeBucket(slice.taxType)),
        ),
        roth: balanceOf(
          catSlices.filter((slice) => isTaxFreeBucket(slice.taxType)),
        ),
      };
    } else if (cfg.balanceStructure === "basis_tracking") {
      byAccount[cat] = {
        structure: "basis_tracking" as const,
        balance: balanceOf(catSlices),
        basis: sum(catSlices, (slice) => slice.costBasis!),
      };
    } else {
      byAccount[cat] = {
        structure: "single_bucket" as const,
        balance: balanceOf(catSlices),
      };
    }
  }
  const view = {
    individualAccountBalances: filtered,
    sliceTotals: slices,
    balanceByTaxType: byTax,
    balanceByAccount: byAccount,
  };
  if (yearRow.phase !== "decumulation") {
    // Contributions rebuilt from what the kept accounts received (the engine
    // routes per category). Routing flags (caps, remaining space, overflow)
    // stay household-wide, as for withdrawals below.
    return {
      ...yearRow,
      ...view,
      slots: yearRow.slots.map((slot) => {
        const catSlices = slices.filter(
          (slice) => slice.category === slot.category,
        );
        return {
          ...slot,
          employeeContrib: sum(catSlices, ownSaving),
          employerMatch: sum(catSlices, (slice) => slice.employerMatch),
          rothContrib: sum(
            catSlices.filter((slice) => isTaxFreeBucket(slice.taxType)),
            (slice) => slice.contribution,
          ),
          traditionalContrib: sum(
            catSlices.filter((slice) => isPreTaxType(slice.taxType)),
            (slice) => slice.contribution,
          ),
        };
      }),
      totalEmployee: sum(slices, ownSaving),
      totalEmployer: sum(slices, (slice) => slice.employerMatch),
      totalRoth: sum(
        slices.filter((slice) => isTaxFreeBucket(slice.taxType)),
        (slice) => slice.contribution,
      ),
      totalTraditional: sum(
        slices.filter((slice) => isPreTaxType(slice.taxType)),
        (slice) => slice.contribution,
      ),
    };
  }

  // Withdrawals rescoped to the balances' account subset by summing the kept
  // slices' draws. Routing flags (cappedByAccount/cappedByTaxType/
  // remainingNeed) stay household-wide: they reflect a real global constraint.
  const filteredSlots = yearRow.slots.map((slot) => {
    const catSlices = slices.filter(
      (slice) => slice.category === slot.category,
    );
    const drawn = (of: SliceTotal[]) => sum(of, (slice) => slice.withdrawal);
    const cfg = getAccountTypeConfig(slot.category);
    let withdrawal: number;
    let rothWithdrawal: number;
    let traditionalWithdrawal: number;
    if (cfg.balanceStructure === "roth_traditional") {
      traditionalWithdrawal = drawn(
        catSlices.filter((slice) => !isTaxFreeBucket(slice.taxType)),
      );
      rothWithdrawal = drawn(
        catSlices.filter((slice) => isTaxFreeBucket(slice.taxType)),
      );
      withdrawal = roundToCents(traditionalWithdrawal + rothWithdrawal);
    } else {
      withdrawal = drawn(catSlices);
      rothWithdrawal = 0;
      traditionalWithdrawal = 0;
    }
    // A draw's basis and gains aren't stated per slice: prorate the slot's
    // by the withdrawal ratio.
    const ratio = safeDivide(withdrawal, slot.withdrawal);
    return {
      ...slot,
      withdrawal,
      rothWithdrawal,
      traditionalWithdrawal,
      basisPortion:
        slot.basisPortion != null
          ? roundToCents(slot.basisPortion * ratio)
          : slot.basisPortion,
      gainsPortion:
        slot.gainsPortion != null
          ? roundToCents(slot.gainsPortion * ratio)
          : slot.gainsPortion,
    };
  });
  const totalWithdrawal = roundToCents(
    filteredSlots.reduce((s, sl) => s + sl.withdrawal, 0),
  );
  const totalTraditionalWithdrawal = roundToCents(
    filteredSlots.reduce((s, sl) => s + sl.traditionalWithdrawal, 0),
  );
  const totalRothWithdrawal = roundToCents(
    filteredSlots.reduce((s, sl) => s + sl.rothWithdrawal, 0),
  );

  // targetWithdrawal/taxCost scale by the same ratio as the slots, so a fully
  // funded scoped plan never reads as underfunded (effectiveTaxRate is
  // unchanged). Expenses and RMD/QCD figures stay household-wide obligations.
  const targetRatio = safeDivide(totalWithdrawal, yearRow.totalWithdrawal, 1);
  const targetWithdrawal = roundToCents(yearRow.targetWithdrawal * targetRatio);
  // Only the withdrawal's tax scales; tax on Social Security is the
  // household's, whichever accounts this view shows.
  const taxCost = roundToCents(
    (yearRow.taxCost - yearRow.ssTaxCost) * targetRatio + yearRow.ssTaxCost,
  );

  return {
    ...yearRow,
    ...view,
    slots: filteredSlots,
    totalWithdrawal,
    totalTraditionalWithdrawal,
    totalRothWithdrawal,
    targetWithdrawal,
    taxCost,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isAccumYear(
  yearRow: EngineYearProjection,
): yearRow is EngineAccumulationYear {
  return yearRow.phase === "accumulation";
}
