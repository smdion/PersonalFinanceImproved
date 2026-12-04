/** Where the Tax Buckets "at retirement" view stands: the close of the last
 *  working year, or today's opening balances when retirement starts in year 0. */
import type {
  EngineAccumulationYear,
  EngineYearProjection,
} from "@/lib/pure/engine/types/index";
import type { AccountAnalysisEntry } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import type {
  AccountKey,
  IndividualAccountYearBalance,
} from "@/lib/pure/accounts/account-balances.types";
import { entryKeyOf } from "@/lib/pure/accounts/account-part";

type TransitionBalance = Pick<
  IndividualAccountYearBalance,
  "balance" | "costBasis" | "roth"
>;

type TransitionPoint = {
  /** The year eligibility is judged in. */
  year: number;
  /** Year 0: a Roth basis row older than it is stale. */
  currentYear: number;
  /** Retirement starts in year 0, so no working year closes before it. */
  startsThisYear: boolean;
  /** The working years through the transition; none when it starts this year. */
  accumulationYears: EngineAccumulationYear[];
  balanceByKey: Map<AccountKey, TransitionBalance>;
};

/** The transition point; null when retirement began before year 0. Year 0's
 *  row closes the first retired year after its draws, so it is never read. */
export function transitionPointOf(
  projectionByYear: EngineYearProjection[],
  nowEntries: AccountAnalysisEntry[],
  retirementYear: number | undefined,
): TransitionPoint | null {
  const accumulationYears = projectionByYear.filter(
    (y): y is EngineAccumulationYear => y.phase === "accumulation",
  );
  const last = accumulationYears.at(-1);
  if (last) {
    return {
      year: last.year,
      currentYear: accumulationYears[0]!.year,
      startsThisYear: false,
      accumulationYears,
      balanceByKey: new Map(
        last.individualAccountBalances.map((b) => [b.accountKey, b]),
      ),
    };
  }
  const yearZero = projectionByYear[0]?.year;
  if (yearZero == null || yearZero !== retirementYear) return null;
  return {
    year: yearZero,
    currentYear: yearZero,
    startsThisYear: true,
    accumulationYears: [],
    balanceByKey: new Map(
      nowEntries.map((now) => [entryKeyOf(now), { balance: now.balance }]),
    ),
  };
}
