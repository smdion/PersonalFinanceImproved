/** Routing with the year's RMD drawn first (UD-04). */
import type { DecumulationSlot } from "../types/routing";
import type { ResolvedDecumulationConfig } from "../types/decumulation";
import type { AccountBalances } from "../../accounts/account-balances.types";
import type {
  EligibilityRecord,
  NonRetirementExclusion,
} from "@/lib/pure/accounts/eligibility";
import { placeWhole } from "@/lib/pure/accounts/place-whole";
import { roundToCents, safeDivide, sumBy } from "../../../utils/math";
import { applySlotsToBalances } from "../balance-utils";
import { capsLeftAfter } from "./caps";
import { bracketRoomFor } from "./bracket-room";
import { mergeDecumulationSlots, routeForMode } from "./index";
import type { RouteBracketInfo, RouteResult } from "./types";

/**
 * `routeForMode` with the RMD's Traditional draw (`rmdFloor`, by category),
 * up to the target, taken first: the mode routes only what's left of the
 * target, on the balances, caps and bracket room the RMD leaves.
 */
export function routeRmdFirst(
  rmdFloor: readonly DecumulationSlot[],
  targetWithdrawal: number,
  config: ResolvedDecumulationConfig,
  balances: AccountBalances,
  bracketInfo: RouteBracketInfo,
  exposure: EligibilityRecord | undefined,
  nonRetirement: NonRetirementExclusion,
): RouteResult {
  const start = rmdFirstStart(targetWithdrawal, {
    rmdFloor,
    config,
    accountBalance: balances,
  });
  return routeFromStart(start, bracketInfo, exposure, nonRetirement);
}

/** What the RMD drawn first leaves the mode: the rest of the target, the caps
 *  and the balances. It reads no bracket input, so one start serves every
 *  routing of the same target. */
export function rmdFirstStart(
  targetWithdrawal: number,
  year: {
    rmdFloor: readonly DecumulationSlot[];
    config: ResolvedDecumulationConfig;
    accountBalance: AccountBalances;
  },
) {
  const { rmdFloor, config, accountBalance: balances } = year;
  if (rmdFloor.length === 0)
    return { first: null, drawn: 0, rest: targetWithdrawal, config, balances };
  const first = rmdFirstSlots(rmdFloor, targetWithdrawal);
  const drawn = sumBy(first, (s) => s.traditionalWithdrawal);
  return {
    first,
    drawn,
    rest: roundToCents(targetWithdrawal - drawn),
    config: capsLeftAfter(config, first),
    balances: applySlotsToBalances(balances, first),
  };
}

/** Routes the rest of a start's target on what the RMD left (`routeRmdFirst`). */
export function routeFromStart(
  start: ReturnType<typeof rmdFirstStart>,
  bracketInfo: RouteBracketInfo,
  exposure: EligibilityRecord | undefined,
  nonRetirement: NonRetirementExclusion,
): RouteResult {
  const { first, drawn, config, balances } = start;
  if (first === null)
    return routeForMode(
      start.rest,
      config,
      balances,
      bracketInfo,
      exposure,
      nonRetirement,
    );
  const rest = routeForMode(
    start.rest,
    config,
    balances,
    withIncomeBeside(bracketInfo, drawn),
    exposure,
    nonRetirement,
  );
  return {
    ...rest,
    slots: mergeDecumulationSlots(first, rest.slots),
    // The year's bracket room before the RMD: the RMD counts inside it, not in
    // the other taxable income.
    ...(rest.bracketRoom !== undefined && {
      bracketRoom: bracketRoomFor(bracketInfo),
    }),
  };
}

/** The RMD's slots, scaled down to the target when it is larger, to the cent. */
function rmdFirstSlots(
  rmdFloor: readonly DecumulationSlot[],
  targetWithdrawal: number,
): DecumulationSlot[] {
  const total = sumBy(rmdFloor, (s) => s.traditionalWithdrawal);
  const amount = roundToCents(Math.min(targetWithdrawal, total));
  const share = safeDivide(amount, total);
  const placed = placeWhole(
    amount,
    rmdFloor.map((s) => s.traditionalWithdrawal * share),
  );
  return rmdFloor
    .map((s, i) => ({
      category: s.category,
      withdrawal: placed[i]!,
      traditionalWithdrawal: placed[i]!,
      rothWithdrawal: 0,
      cappedByAccount: false,
      cappedByTaxType: false,
      remainingNeed: 0,
    }))
    .filter((s) => s.withdrawal > 0);
}

/** Routing's bracket input with the RMD's draw as income beside the rest of
 *  the draw: in the bracket room and Social Security's provisional income,
 *  and out of the Traditional a conversion can still take. */
function withIncomeBeside(
  info: RouteBracketInfo,
  drawn: number,
): RouteBracketInfo {
  return {
    ...info,
    taxableSS: info.taxableSS + drawn,
    ...(info.ssIncome && {
      ssIncome: {
        ...info.ssIncome,
        otherIncome: info.ssIncome.otherIncome + drawn,
      },
    }),
    ...(info.magiBeforeThisDraw !== undefined && {
      magiBeforeThisDraw: info.magiBeforeThisDraw + drawn,
    }),
    ...(info.conversionSource !== undefined && {
      conversionSource: Math.max(0, info.conversionSource - drawn),
    }),
  };
}
