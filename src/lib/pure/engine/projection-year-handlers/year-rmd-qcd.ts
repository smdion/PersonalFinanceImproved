/** The decumulation year's RMD owed by each owner, then each owner's QCD. */
import type { resolveDecumulationConfig } from "../override-resolution";
import {
  isPreTaxType,
  isQcdEligible,
  isRetirementMoney,
} from "../../../config/account-types";
import { computeQcdAmounts, totalQcdAmount } from "../qcd";
import { debitByBalance } from "../individual-accounts/debit-by-balance";
import { reachesAgeRule } from "@/lib/pure/household/age";
import { rmdOwnerOf } from "../rmd-enforcement";
import { rmdIncomeByOwner } from "./decumulation-income";
import { settle } from "./settle";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** Each owner's RMD owed this year, then the QCDs debited from their IRAs. */
export function yearRmdAndQcd(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: number,
  config: ReturnType<typeof resolveDecumulationConfig>,
) {
  const owed = rmdIncomeByOwner(ctx, state, year);
  const qcd = qcdStep(ctx, state, year, config);
  settle(ctx, state, "decumulation.qcd");
  return { owed, qcd };
}

/** Each owner's QCD this year, debited from that owner's own
 *  Retirement-parented IRAs; the settled point after it gives the
 *  categories and tax buckets. */
export function qcdStep(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: number,
  config: ReturnType<typeof resolveDecumulationConfig>,
) {
  const { holdsRealAccount, indAccounts, indKey } = ctx;
  const { decumulationDefaults } = ctx.input;
  const { indBalance } = state;
  // A QCD satisfies part of an owner's RMD tax-free, so it runs before the
  // tax estimate. Eligibility is the QCD age (AGE_RULES.qcd, 70½ by birth
  // month), not the RMD start age: every person, one included.
  let totalQcd = 0;
  let qcdByPerson: { personId: number; qcdAmount: number }[] = [];
  const qcdEligiblePersonIds = holdsRealAccount
    ? ctx.input.people
        .filter((p) => reachesAgeRule(p.birthYear, "qcd", year, p.birthMonth))
        .map((p) => p.personId)
    : [];
  if (qcdEligiblePersonIds.length > 0) {
    const iraTradByPerson = new Map<number, number>();
    for (const ia of indAccounts) {
      if (
        isQcdEligible(ia.category) &&
        rmdOwnerOf(ia, ctx.primaryPersonId) != null &&
        isPreTaxType(ia.taxType) &&
        // A Portfolio-parented IRA isn't retirement money: no QCD capacity.
        isRetirementMoney(ia.parentCategory)
      ) {
        const balance = indBalance.get(indKey(ia)) ?? 0;
        const owner = rmdOwnerOf(ia, ctx.primaryPersonId)!;
        iraTradByPerson.set(owner, (iraTradByPerson.get(owner) ?? 0) + balance);
      }
    }
    // The QCD limit is CPI-indexed (IRC 408(d)(8)(G)), grown like the standard deduction.
    const { qcdAnnualLimit, taxDataYear } =
      decumulationDefaults.distributionTaxRates;
    qcdByPerson = computeQcdAmounts(
      config.qcdMaximize,
      qcdEligiblePersonIds.map((personId) => ({
        personId,
        iraTraditionalBalance: iraTradByPerson.get(personId) ?? 0,
      })),
      qcdAnnualLimit * ctx.inflation.growthSinceVintage(year, taxDataYear),
    );
    totalQcd = totalQcdAmount(qcdByPerson);
    if (totalQcd > 0) {
      // A QCD leaves one owner's own Retirement-parented IRAs, by balance,
      // never pooled over every IRA in the category.
      for (const { personId, qcdAmount } of qcdByPerson) {
        if (qcdAmount <= 0) continue;
        const personIraAccounts = indAccounts.filter(
          (ia) =>
            isQcdEligible(ia.category) &&
            rmdOwnerOf(ia, ctx.primaryPersonId) === personId &&
            isPreTaxType(ia.taxType) &&
            isRetirementMoney(ia.parentCategory),
        );
        debitByBalance(
          { balances: indBalance, keyOf: indKey },
          personIraAccounts,
          qcdAmount,
        );
      }
    }
  }

  return { totalQcd, qcdByPerson };
}
