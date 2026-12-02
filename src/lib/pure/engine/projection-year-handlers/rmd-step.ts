/** The year's RMD step: each RMD on the routed draw. */
import { roundToCents, sumBy } from "../../../utils/math";
import { isPreTaxType } from "../../../config/account-types";
import { isHeldPart } from "../../accounts/account-part";
import { getRmdFactor } from "../../../config/rmd-tables";
import type { routeRmdFirst } from "../withdrawal-routing/rmd-first";
import type { rmdIncomeByOwner } from "./decumulation-income";
import { enforceYearRmds, type qcdStep } from "./year-rmd-qcd";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The routed draw's totals with each RMD enforced (UD-04): routing drew the
 *  RMD first, up to the target; an RMD past the target adds Traditional on
 *  top (`rmdAdded`), and only that can be excess past the need. */
export function enforceYearRmd(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  route: {
    slots: ReturnType<typeof routeRmdFirst>["slots"];
    routeWarnings: string[];
  },
  owed: ReturnType<typeof rmdIncomeByOwner>,
  qcd: ReturnType<typeof qcdStep>,
) {
  const { rmdStartAge } = ctx;
  const { priorYearEndTradBalance } = state;
  const { age } = thisYear;
  const { slots, routeWarnings } = route;
  const { perOwnerRmd, rmdByPerson, perPersonRmdTotal } = owed;
  let totalWithdrawal = roundToCents(sumBy(slots, (s) => s.withdrawal));
  const totalRothWithdrawal = roundToCents(
    sumBy(slots, (s) => s.rothWithdrawal),
  );
  let totalTraditionalWithdrawal = roundToCents(
    sumBy(slots, (s) => s.traditionalWithdrawal),
  );

  // The household path's divisor, shown as its RMD's working (not per owner).
  const rmdDivisor =
    !perOwnerRmd &&
    rmdStartAge != null &&
    age >= rmdStartAge &&
    priorYearEndTradBalance > 0
      ? (getRmdFactor(age, null) ?? undefined)
      : undefined;

  // Each RMD's minimum Traditional withdrawal, enforced (rmd-enforcement.ts).
  const draw = { slots, totalTraditionalWithdrawal, totalWithdrawal };
  const { ownerRmd, rmdResult } = enforceYearRmds(
    ctx,
    state,
    thisYear.setup,
    draw,
    owed,
    qcd,
  );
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
      ctx.indAccounts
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
