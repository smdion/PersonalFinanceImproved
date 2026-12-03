/**
 * Answer key, an RMD every year from each owner's RMD age, before
 * withdrawals start (RET-03, RET-05; decision D5). Worked by hand from
 * the regulations first, never read from `src/`. Invented households only.
 *
 * Citations: IRC 401(a)(9)(C)(v) as amended by SECURE 2.0 § 107 (the
 * required beginning age is 73 for anyone born 1951-1959); IRC 408(a)(6)
 * (IRAs follow 401(a)(9)); Treas. Reg. § 1.401(a)(9)-2(b) (the
 * still-working exception is the employer's own plan, never an IRA);
 * Treas. Reg. § 1.401(a)(9)-5(b), (c) (each year's RMD is the prior
 * Dec 31 balance over the divisor for the owner's age that year);
 * Treas. Reg. § 1.401(a)(9)-9(c), Pub 590-B (2025) Table III (Uniform
 * Lifetime: 73 → 26.5, 74 → 25.5, 75 → 24.6). Every household here is
 * 0% return, plan start 2026-01-01, so the opening balance is the
 * Dec 31, 2025 balance.
 */
import { describe } from "vitest";
import { xfail, runOneYear } from "../../fixtures/answer-key";
import {
  engineHousehold,
  type KeyHousehold,
} from "../../fixtures/answer-key-household";

function iraEnd(h: KeyHousehold, year: number, name: string): number {
  const r = runOneYear(engineHousehold(h), year);
  const ira = r.individualAccountBalances.find((a) => a.name === name);
  if (!ira) throw new Error(`no ${name} in ${year}`);
  return ira.balance;
}

const D5 =
  'v0.11.1 RR10 "RMDs every year from each owner\'s RMD age" (decision D5)';

// Single, born 1953, works on at $100,000 to 2030 (a working year, no
// draw: spending $30,000 is well inside pay). A $265,000 Traditional IRA.
// The RMD age for 1953 is 73, reached in 2026; an IRA has no
// still-working exception.
// 2026: 265,000 / 26.5 = 10,000.00 → the IRA ends 255,000.00.
// 2027: 255,000 / 25.5 = 10,000.00 → 245,000.00.
// Today a working year takes none: 265,000.00 both years.
const working: KeyHousehold = {
  status: "Single",
  people: [{ birthYear: 1953, job: { salary: 100_000, lastYear: 2030 } }],
  traditionalIra: 265_000,
  spending: 30_000,
  endYear: 2032,
};

// The same worker also holds a $255,000 Traditional 401(k) at the job
// they still work (its linked job active, 0% contributions). The 401(k)
// waits under the still-working exception; the IRA doesn't, and its RMD
// is on its own balance: an IRA's RMD can't be met from a 401(k), and an
// employer plan's RMD is figured plan by plan (Treas. Reg. § 1.408-8,
// Q&A-9 aggregates IRAs only).
// 2026: IRA 265,000 / 26.5 = 10,000.00 → 255,000.00; 401(k) 255,000.00.
// 2027: IRA 255,000 / 25.5 = 10,000.00 → 245,000.00; 401(k) 255,000.00.
// Today a working year takes none: the IRA stays 265,000.00 both years.
const stillWorking: KeyHousehold = {
  ...working,
  employer401k: 255_000,
};

// MFJ. Person 1, born 1951, retired (a $0 job that ended in 2020), owns
// a $246,000 Traditional IRA; person 2, born 1960, works on at $100,000
// to 2030 and owns a $100,000 Traditional IRA. Spending $30,000, inside
// pay: a gap year with no draw. Each owner's RMD is their own: person 1
// is 75 (246,000 / 24.6 = 10,000.00 → 236,000.00); person 2 is 66, short
// of 73, so owes none (100,000.00 stays). Today: 246,000.00 and 100,000.00.
const gap: KeyHousehold = {
  status: "MFJ",
  people: [
    { birthYear: 1951, job: { salary: 0, lastYear: 2020 } },
    { birthYear: 1960, job: { salary: 100_000, lastYear: 2030 } },
  ],
  traditionalIra: 246_000,
  spouseTraditionalIra: 100_000,
  spending: 30_000,
  endYear: 2032,
};

describe("answer key: RMDs before withdrawals start", () => {
  xfail({
    id: "ret/RR10-W1 [RET-03]",
    todo: D5,
    run: () => ({
      y2026: iraEnd(working, 2026, "A IRA"),
      y2027: iraEnd(working, 2027, "A IRA"),
    }),
    expected: { y2026: 255_000, y2027: 245_000 },
    today: { y2026: 265_000, y2027: 265_000 },
    tolerance: 1,
  });
  xfail({
    id: "ret/RR10-W2 [RET-05]",
    todo: D5,
    run: () => ({
      ira2026: iraEnd(stillWorking, 2026, "A IRA"),
      plan2026: iraEnd(stillWorking, 2026, "A 401(k)"),
      ira2027: iraEnd(stillWorking, 2027, "A IRA"),
      plan2027: iraEnd(stillWorking, 2027, "A 401(k)"),
    }),
    expected: {
      ira2026: 255_000,
      plan2026: 255_000,
      ira2027: 245_000,
      plan2027: 255_000,
    },
    today: {
      ira2026: 265_000,
      plan2026: 255_000,
      ira2027: 265_000,
      plan2027: 255_000,
    },
    tolerance: 1,
  });
  xfail({
    id: "ret/RR10-G1 [RET-05]",
    todo: D5,
    run: () => ({
      owner1: iraEnd(gap, 2026, "A IRA"),
      owner2: iraEnd(gap, 2026, "B IRA"),
    }),
    expected: { owner1: 236_000, owner2: 100_000 },
    today: { owner1: 246_000, owner2: 100_000 },
    tolerance: 1,
  });
});
