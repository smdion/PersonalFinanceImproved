import { sumBy } from "@/lib/utils/math";
import {
  parseReturnFilingStatus,
  spousePair,
  type SpouseLink,
} from "@/lib/config/filing-status";
import { SPOUSAL_IRA_FILING_STATUSES } from "@/lib/config/tax-params";
import type { CapContext, CapRow } from "./contribution-caps.types";
import { isAlreadyIn } from "./already-in";

/** The ids of the two spouses whose pay a spousal IRA joins (IRC 219(c)): the joint return's pair
 *  (spousePair). None on another status, or with no pair known. Anyone else files their own return. */
export function iraSpouses(
  filingStatus: string | null,
  people: readonly SpouseLink[],
): number[] {
  const status = parseReturnFilingStatus(filingStatus);
  const pair =
    status && SPOUSAL_IRA_FILING_STATUSES.includes(status)
      ? spousePair(status, people, (p) => p)
      : null;
  return pair ? pair.map((p) => p.id) : [];
}

/** Holds each limit group's IRA rows (`bounded`) to taxable compensation:
 *  own pay, and for a spouse with less pay the other spouse's room (`spouses`, iraSpouses). */
export function holdIraRowsToCompensation(
  bounded: Map<string, number[]>,
  spouses: readonly number[],
  compensation: Map<number, number | null>,
  rows: readonly CapRow[],
  holdTo: (index: readonly number[], room: number) => void,
  /** Each row's employee money as held so far (holdTo updates it). */
  kept: readonly number[],
): void {
  /** Their IRA money in the group so far (a higher earner's is already held). */
  const iraMoney = (index: readonly number[], pid: number) =>
    sumBy(index, (i) => (rows[i]!.personId === pid ? kept[i]! : 0));
  for (const index of bounded.values()) {
    // Each person is held to their own pay, the higher earner first; the
    // spouse with less pay adds the other's pay less the other's IRA money
    // (IRC 219(c)), IRA or not.
    const pids = [...new Set(index.map((i) => rows[i]!.personId!))].sort(
      (a, b) => (compensation.get(b) ?? 0) - (compensation.get(a) ?? 0),
    );
    for (const pid of pids) {
      const own = compensation.get(pid) ?? null;
      const spouse = spouses.includes(pid)
        ? spouses.find((q) => q !== pid)
        : undefined;
      const theirs =
        spouse === undefined ? 0 : (compensation.get(spouse) ?? null);
      // Unknown pay, their own or their spouse's: no bound.
      if (own === null || theirs === null) continue;
      const spouseRoom =
        spouse !== undefined && theirs > own
          ? Math.max(0, theirs - iraMoney(index, spouse))
          : 0;
      // Money already in is held alone first; the rows still being paid take the room it leaves.
      const mine = index.filter((i) => rows[i]!.personId === pid);
      const ended = mine.filter((i) => isAlreadyIn(rows[i]!));
      holdTo(ended, own + spouseRoom);
      const left = own + spouseRoom - sumBy(ended, (i) => kept[i]!);
      holdTo(
        mine.filter((i) => !isAlreadyIn(rows[i]!)),
        Math.max(0, left),
      );
    }
  }
}

export function compensationOf(
  ctx: CapContext,
  rows: readonly CapRow[],
  kept: readonly number[],
) {
  const compensation = new Map(
    ctx.people.map((p) => [
      p.id,
      p.wages === null
        ? null
        : Math.max(
            0,
            p.wages -
              sumBy(
                rows.flatMap((r, i) =>
                  r.personId === p.id && r.reducesCompensation ? [i] : [],
                ),
                (i) => kept[i]!,
              ),
          ),
    ]),
  );

  return { compensation };
}
