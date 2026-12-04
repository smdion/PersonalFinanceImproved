import { sumBy } from "@/lib/utils/math";
import type { CapContext, CapRow } from "./contribution-caps.types";
import { isAlreadyIn } from "./already-in";

/** Holds each limit group's IRA rows (`bounded`) to taxable compensation:
 *  own pay, and on a joint return the lower earner's spousal room. */
export function holdIraRowsToCompensation(
  bounded: Map<string, number[]>,
  spousal: boolean,
  compensation: Map<number, number | null>,
  rows: readonly CapRow[],
  holdTo: (index: readonly number[], room: number) => void,
  /** Each row's employee money as held so far (holdTo updates it). */
  kept: readonly number[],
): void {
  const comps = [...compensation];
  /** Their IRA money in the group so far (a higher earner's is already held). */
  const iraMoney = (index: readonly number[], pid: number) =>
    sumBy(index, (i) => (rows[i]!.personId === pid ? kept[i]! : 0));
  for (const index of bounded.values()) {
    // Unknown compensation for anyone on a joint return = no bound.
    if (spousal && comps.some(([, c]) => c === null)) continue;
    // Each person is held to their own pay, the higher earner first; on a
    // joint return the spouse with less pay adds the other's pay less the
    // other's IRA money (IRC 219(c)), IRA or not.
    const pids = [...new Set(index.map((i) => rows[i]!.personId!))].sort(
      (a, b) => (compensation.get(b) ?? 0) - (compensation.get(a) ?? 0),
    );
    for (const pid of pids) {
      const own = compensation.get(pid) ?? null;
      if (own === null) continue;
      const lower = spousal && comps.some(([, c]) => c! > own);
      const spouses = lower
        ? sumBy(comps, ([q, c]) =>
            q === pid ? 0 : Math.max(0, c! - iraMoney(index, q)),
          )
        : 0;
      // Money already in is held alone first; the rows still being paid take the room it leaves.
      const theirs = index.filter((i) => rows[i]!.personId === pid);
      const ended = theirs.filter((i) => isAlreadyIn(rows[i]!));
      holdTo(ended, own + spouses);
      const left = own + spouses - sumBy(ended, (i) => kept[i]!);
      holdTo(
        theirs.filter((i) => !isAlreadyIn(rows[i]!)),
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
