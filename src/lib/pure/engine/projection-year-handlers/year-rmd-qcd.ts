/** The decumulation year's RMD owed by each owner, each owner's QCD, and each
 *  RMD enforced on a draw: on none before routing, then on the routed draw. */
import { roundToCents, safeDivide } from "../../../utils/math";
import {
  isPreTaxType,
  isQcdEligible,
  isRetirementMoney,
} from "../../../config/account-types";
import { computeQcdAmounts, totalQcdAmount } from "../qcd";
import { yearTaxRates } from "../bracket-growth";
import { debitByBalance } from "../individual-accounts/debit-by-balance";
import { reachesAgeRule } from "@/lib/pure/household/age";
import { enforceOwnerRmds, enforceRmd, rmdOwnerOf } from "../rmd-enforcement";
import type { resolveDecumulationConfig } from "../override-resolution";
import type { DecumulationSlot } from "../types/routing";
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import { rmdIncomeByOwner } from "./decumulation-income";
import { settle } from "./settle";
import { ownerPriorYearEndTrad, ownerRmdParts } from "./helpers";
import type {
  DecumulationSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** Each owner's RMD owed this year, then the QCDs debited from their IRAs,
 *  then what's left of each RMD as the draw routing takes first. */
export function yearRmdAndQcd(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
  config: ReturnType<typeof resolveDecumulationConfig>,
) {
  const owed = rmdIncomeByOwner(ctx, state, setup.year);
  const qcd = qcdStep(ctx, state, setup.year, config);
  settle(ctx, state, "decumulation.qcd");
  return { owed, qcd, ...yearRmdFloor(ctx, state, setup, owed, qcd) };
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
    const { qcdAnnualLimit, taxDataYear } = yearTaxRates(
      decumulationDefaults.distributionTaxRates,
      year,
    );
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

/** Each RMD enforced on `draw` (rmd-enforcement.ts), its slots mutated. */
export function enforceYearRmds(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: Pick<DecumulationSetup, "age" | "nonRetirement">,
  draw: {
    slots: DecumulationSlot[];
    totalTraditionalWithdrawal: number;
    totalWithdrawal: number;
  },
  owed: ReturnType<typeof rmdIncomeByOwner>,
  qcd: ReturnType<typeof qcdStep>,
) {
  const { rmdStartAge, indKey } = ctx;
  const { priorYearEndTradBalance, accountBalance, indBalance } = state;
  const { age, nonRetirement } = setup;
  const { slots, totalTraditionalWithdrawal, totalWithdrawal } = draw;
  const { year, perOwnerRmd, rmdByPerson } = owed;
  const { qcdByPerson, totalQcd } = qcd;
  // Each owner's Retirement parts owe their share less the owner's own QCD:
  // the QCD'd part already left the account tax-free.
  const ownerRmd = perOwnerRmd
    ? enforceOwnerRmds({
        owners: (rmdByPerson ?? []).map(({ personId, personName, amount }) => ({
          personId,
          personName,
          required: roundToCents(
            Math.max(
              0,
              amount -
                portfolioRmdShare(ctx, state, { personId, amount }, year) -
                (qcdByPerson.find((q) => q.personId === personId)?.qcdAmount ??
                  0),
            ),
          ),
        })),
        primaryPersonId: ctx.primaryPersonId,
        slots,
        totalTraditionalWithdrawal,
        totalWithdrawal,
        accountBalance,
        // Only the parts that owe this year's RMD take its pins.
        indAccounts: (rmdByPerson ?? []).flatMap((p) =>
          ownerRmdParts(ctx, p.personId, year),
        ),
        indKey,
        indBalance,
        nonRetirement,
      })
    : null;
  const rmdResult =
    ownerRmd ??
    enforceRmd({
      age,
      rmdStartAge,
      priorYearEndTradBalance,
      slots,
      totalTraditionalWithdrawal,
      totalWithdrawal,
      accountBalance,
      nonRetirement,
      qcdCredit: totalQcd,
    });
  return { ownerRmd, rmdResult };
}

/** The part of an owner's RMD their Portfolio-parented Traditional parts pay: the RMD × those
 *  parts' share of the owner's prior year-end Traditional balance, so each parent pays its own. */
export function portfolioRmdShare(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  owner: { personId: number; amount: number },
  year: number,
): number {
  const { personId } = owner;
  const all = ownerPriorYearEndTrad(ctx, state, personId, year);
  const parts = [ctx, state, personId, year, isPortfolio] as const;
  const portfolio = ownerPriorYearEndTrad(...parts);
  return roundToCents(owner.amount * safeDivide(portfolio, all));
}

/** A part held as Portfolio money. */
export const isPortfolio = (
  ia: Pick<IndividualAccountInput, "parentCategory">,
) => !isRetirementMoney(ia.parentCategory);

/** The year's RMDs as Traditional draws by category, before routing (the dollars that
 *  count toward the year's need first, UD-04), and each owner's pins on their parts. */
export function yearRmdFloor(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: Pick<DecumulationSetup, "age" | "nonRetirement">,
  owed: ReturnType<typeof rmdIncomeByOwner>,
  qcd: ReturnType<typeof qcdStep>,
) {
  const slots: DecumulationSlot[] = [];
  const none = { slots, totalTraditionalWithdrawal: 0, totalWithdrawal: 0 };
  const { ownerRmd } = enforceYearRmds(ctx, state, setup, none, owed, qcd);
  return { rmdFloor: slots, rmdPins: ownerRmd?.pins };
}
