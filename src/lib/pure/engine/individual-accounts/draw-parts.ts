/** A year's routed draw followed to each part, one path for the solver's trial and the real year. */
import type { DecumulationSlot } from "../types/routing";
import type { EnginePart } from "../../accounts/account-balances.types";
import type { IndKeyFn } from "@/lib/pure/accounts/account-part";
import type { EligibilityRecord } from "@/lib/pure/accounts/eligibility";
import type { RothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import { splitRothWithdrawalForTax } from "@/lib/pure/tax/roth-distribution-tax";
import { computeEarlyWithdrawalPenalty } from "@/lib/pure/accounts/early-withdrawal-penalty";
import { followDraws } from "../brokerage-basis";
import { depleteIndividualBasis } from "./ledger";
import { distributeWithdrawals } from "./withdrawals";

/** Each part's owner birth, keyed: what Roth qualification reads. */
type RothOwners = Parameters<typeof splitRothWithdrawalForTax>[0]["accounts"];

export function rothOwnersOf(
  accounts: readonly EnginePart[],
  keyOf: IndKeyFn,
): RothOwners {
  return accounts.map((part) => ({
    indKey: keyOf(part),
    ownerBirth: part.ownerBirth,
  }));
}

/** The slots spread to the parts on copies of the maps (each owner's RMD pins first), the Roth
 *  basis drawn, the Roth growth's taxable share (before the owner's 59½; a joint part counts as
 *  qualified) and the penalty on the draw. With `brokerageBasis`, each brokerage's basis follows. */
export function drawFromParts(
  parts: {
    accounts: EnginePart[];
    keyOf: IndKeyFn;
    balances: ReadonlyMap<string, number>;
    rothBasis: ReadonlyMap<string, RothBasisState>;
    brokerageBasis?: ReadonlyMap<string, number>;
    rothOwners: RothOwners;
  },
  draw: {
    slots: DecumulationSlot[];
    eligibility: EligibilityRecord | undefined;
    pins: ReadonlyMap<string, number> | undefined;
    year: number;
  },
) {
  const { accounts, keyOf } = parts;
  const { eligibility } = draw;
  const balances = new Map(parts.balances);
  const rothBasis = new Map(parts.rothBasis);
  const brokerageBasis = new Map(parts.brokerageBasis);
  const spread = () =>
    distributeWithdrawals(
      draw.slots,
      accounts,
      keyOf,
      balances,
      eligibility,
      draw.pins,
    );
  const drawn = parts.brokerageBasis
    ? followDraws(accounts, keyOf, balances, brokerageBasis, spread)
    : spread();
  const withdrawals = drawn.decumulationIndWithdrawal;
  const basisDraws = depleteIndividualBasis({
    indAccounts: accounts,
    indKey: keyOf,
    indBasis: rothBasis,
    preWithdrawalBalance: parts.balances,
    withdrawals,
  });
  const rothTaxSplit = splitRothWithdrawalForTax({
    accounts: parts.rothOwners,
    draws: basisDraws,
    year: draw.year,
  });
  // 0 when routing kept penalized money out (the default) outside the year 59½
  // falls, priced otherwise.
  const earlyWithdrawalPenalty = eligibility
    ? computeEarlyWithdrawalPenalty({
        exposure: eligibility,
        withdrawnByKey: withdrawals,
      })
    : { penaltyCost: 0, penalizedAmount: 0, byKey: new Map() };
  return {
    ...drawn,
    basisDraws,
    rothTaxSplit,
    earlyWithdrawalPenalty,
    ledger: {
      indBalance: balances,
      brokBasis: brokerageBasis,
      indBasis: rothBasis,
    },
  };
}
