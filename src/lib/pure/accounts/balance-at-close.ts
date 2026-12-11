/** A feed's balance at a market close, from its reports dated by close, and
 *  what changed into a close: the balance, and money added beside the
 *  market's move. */
import { previousTradingDay } from "../investments/market-calendar";

/** A feed's balance at a close: its latest report on or before it. The
 *  close a change runs `into` is told only once the feed is seen since. */
export type BalanceAt = (
  feedId: number,
  day: string,
  into: boolean,
) => number | null;

/** BalanceAt from each feed's reports, dated by close and oldest first, and
 *  the close each feed's last sighting shows. A report is dated when the
 *  balance became what it is: a quiet balance sends no new one. */
export function balanceAtFrom(
  reportsOf: (feedId: number) => readonly { day: string; balance: number }[],
  seenThrough: ReadonlyMap<number, string>,
): BalanceAt {
  return (feedId, day, into) => {
    const reports = reportsOf(feedId);
    const told =
      (seenThrough.get(feedId) ?? "") >= day ||
      reports.some((r) => r.day >= day);
    if (into && !told) return null;
    const report = reports.findLast((r) => r.day <= day);
    return report ? report.balance : null;
  };
}

/** The feeds' balance at `day` less at the close before, unrounded; null
 *  when either can't be told for any of them. */
export function balanceChangeInto(
  feedIds: readonly number[],
  day: string,
  balanceAt: BalanceAt,
): number | null {
  let change = 0;
  for (const id of feedIds) {
    const now = balanceAt(id, day, true);
    const before = balanceAt(id, previousTradingDay(day), false);
    if (now === null || before === null) return null;
    change += now - before;
  }
  return change;
}

/** Money in or out of an entry into a close: its balance change less the
 *  market's move, else what its share counts show. An unchanged balance
 *  whose funds moved is a report not refreshed: not told. */
export function addedFrom(
  change: number | null,
  move: number | null,
  fromShares: () => number | null,
): number | null {
  return move !== null && change !== null && (change !== 0 || move === 0)
    ? Math.round((change - move) * 100) / 100
    : fromShares();
}
