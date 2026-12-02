/** The year's RMD step: the RMD on the routed draw. */
import { roundToCents, sumBy } from "../../../utils/math";
import { isPreTaxType } from "../../../config/account-types";
import { isHeldPart } from "../../accounts/account-part";
import { enforceOwnerRmds, enforceRmd } from "../rmd-enforcement";
import { getRmdFactor } from "../../../config/rmd-tables";
import type { routeForMode } from "../withdrawal-routing";
import type { rmdIncomeByOwner } from "./decumulation-income";
import type { qcdStep } from "./year-rmd-qcd";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The routed draw's totals with each RMD enforced (UD-04): a short RMD adds
 *  Traditional on top (`rmdAdded`), and only that can be excess past the need. */
export function enforceYearRmd(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  route: {
    slots: ReturnType<typeof routeForMode>["slots"];
    routeWarnings: string[];
  },
  owed: ReturnType<typeof rmdIncomeByOwner>,
  qcd: ReturnType<typeof qcdStep>,
) {
  const { rmdStartAge, indAccounts, indKey } = ctx;
  const { priorYearEndTradBalance, accountBalance, indBalance } = state;
  const { age } = thisYear;
  const { nonRetirement } = thisYear.setup;
  const { slots, routeWarnings } = route;
  const { perOwnerRmd, rmdByPerson, perPersonRmdTotal } = owed;
  const { qcdByPerson, totalQcd } = qcd;
  let totalWithdrawal = roundToCents(sumBy(slots, (s) => s.withdrawal));
  const totalRothWithdrawal = roundToCents(
    sumBy(slots, (s) => s.rothWithdrawal),
  );
  let totalTraditionalWithdrawal = roundToCents(
    sumBy(slots, (s) => s.traditionalWithdrawal),
  );

  // Each owner's requirement is reduced by their own QCD only: the QCD'd
  // part already left the account tax-free, so only the rest is enforced.

  // The household path's divisor, shown as its RMD's working (not per owner).
  const rmdDivisor =
    !perOwnerRmd &&
    rmdStartAge != null &&
    age >= rmdStartAge &&
    priorYearEndTradBalance > 0
      ? (getRmdFactor(age, null) ?? undefined)
      : undefined;

  // Each RMD's minimum Traditional withdrawal, enforced (rmd-enforcement.ts).
  const ownerRmd = perOwnerRmd
    ? enforceOwnerRmds({
        owners: (rmdByPerson ?? []).map(({ personId, personName, amount }) => ({
          personId,
          personName,
          required: roundToCents(
            Math.max(
              0,
              amount -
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
        indAccounts,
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
  const { rmdAdded, rmdShortfallAmount } = rmdResult;
  totalTraditionalWithdrawal = rmdResult.totalTraditionalWithdrawal;
  totalWithdrawal = rmdResult.totalWithdrawal;
  routeWarnings.push(...rmdResult.warnings);
  if (ownerRmd && rmdByPerson) {
    for (const p of rmdByPerson) {
      const shortfall = ownerRmd.shortfallByPerson.get(p.personId);
      if (shortfall) p.shortfall = shortfall;
    }
    if (
      !state.rmdNoOwnerWarned &&
      rmdByPerson.some((p) => p.personId === ctx.primaryPersonId) &&
      indAccounts
        .filter(isHeldPart)
        .some((ia) => ia.ownerPersonId == null && isPreTaxType(ia.taxType))
    ) {
      state.rmdNoOwnerWarned = true;
      routeWarnings.push(
        "A Traditional account has no owner — its RMD is counted with the primary person's. Give it an owner so the RMD falls on the right person.",
      );
    }
  }
  // The row's rmdAmount is the full requirement, not the QCD-reduced one
  // enforced: the QCD still satisfies it, without a taxable draw.
  const rmdAmount = ownerRmd
    ? (perPersonRmdTotal ?? 0)
    : "rmdAmount" in rmdResult
      ? rmdResult.rmdAmount
      : 0;

  return {
    totalWithdrawal,
    totalRothWithdrawal,
    totalTraditionalWithdrawal,
    rmdDivisor,
    ownerRmd,
    rmdAdded,
    rmdOverrodeRouting: rmdAdded > 0,
    rmdShortfallAmount,
    rmdAmount,
  };
}
