/**
 * Answer key: each projection year is priced on its own tax year's tables.
 * With 2026 and 2027 both stored and the clock in 2026, the 2026
 * row reads the 2026 tables and the 2027 row the 2027 ones; years after the
 * newest grow from it. IRS limits likewise: the 2026 row's limit is 2026's,
 * the 2027 row's is 2027's, and 2028's is 2027's grown one year at the
 * plan's limit growth.
 *
 * Households are the baseline's engine-ledger H3 and H7 and the hand
 * worksheet's H1 (tests/baseline), seeded on the same clock (2026-03-07,
 * so year 0 is 10 months: spending and Social Security × 10/12, the tax
 * figured on those amounts with the whole standard deduction, as the
 * engine's year 0 does). Every expected figure is worked by hand:
 *
 * - 2026: Rev. Proc. 2025-32 § 4.01 (10% to 12,400 Single, 24,800 MFJ;
 *   12% above) and § 4.14 (basic deduction 16,100 Single, 32,200 MFJ;
 *   65+ add-on 2,050 unmarried, 1,650 married). The 2026 Pub 15-T tables
 *   Ledgr prices with are those brackets shifted by the W-4 line 1g amount.
 * - 2027: Rev. Proc. 2026-35 (deduction 16,600 + 2,100 Single).
 * - Taxable Social Security: IRC 86 (Single 25,000/34,000, MFJ
 *   32,000/44,000; 85% leg past the second base).
 * - Limits: Notice 2025-67 (2026 402(g) 24,500), Notice 2026-66 (2027
 *   25,500).
 * - Year 0 has no prior-year MAGI, so its OBBBA senior deduction is $0
 *   (CALCULATIONS RET-16); year 1 adds 6,000 a 65+ person.
 */
import "./setup-mocks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestCaller } from "./setup";
import { seedHousehold, type Caller, type Household } from "../baseline/seed";
import { LEDGER_HOUSEHOLDS } from "../baseline/households-ledgers";
import { REVIEWED_HOUSEHOLDS } from "../baseline/households-reviewed";
import { cents, xfail } from "../fixtures/answer-key";

/** The baseline's clock: 2026-03-07, noon in Chicago. */
const NOW = new Date("2026-03-07T18:00:00.000Z");
const TODO = 'v0.11.2 TYR "each year priced on its own tax year"';

function householdNamed(list: Household[], key: string): Household {
  const h = list.find((x) => x.key === key);
  if (!h) throw new Error(`no household ${key}`);
  return h;
}

/** The household's projection rows, by calendar year. */
function projectionOf(h: Household) {
  let rows: Promise<Map<number, Record<string, unknown>>>;
  let close: () => void = () => {};
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const t = await createTestCaller();
    close = t.cleanup;
    const caller: Caller = t.caller;
    const ids = await seedHousehold(caller, h);
    rows = caller.projection
      .computeProjection({
        selection: {
          contribution: ids.contributionProfile,
          salary: ids.salaryProfile,
        },
      })
      .then((r) => {
        const years = r.result?.projectionByYear ?? [];
        return new Map(
          years.map((y): [number, Record<string, unknown>] => [
            y.year,
            Object.fromEntries(Object.entries(y)),
          ]),
        );
      });
    await rows;
  }, 60_000);
  afterAll(() => {
    close();
    vi.useRealTimers();
  });
  return async (year: number) => {
    const row = (await rows).get(year);
    if (!row) throw new Error(`${h.key}: no ${year} row`);
    return row;
  };
}

const num = (row: Record<string, unknown>, key: string) => {
  const v = row[key];
  if (typeof v !== "number") throw new Error(`no number at ${key}`);
  return v;
};

/** A decumulation row's tax figures. */
async function taxFigures(
  row: (year: number) => Promise<Record<string, unknown>>,
  year: number,
) {
  const r = await row(year);
  return {
    standardDeduction: num(r, "standardDeduction"),
    totalTraditionalWithdrawal: num(r, "totalTraditionalWithdrawal"),
    taxCost: num(r, "taxCost"),
    taxableSS: num(r, "taxableSS"),
  };
}

describe("answer key: each year on its own tax year", () => {
  /**
   * H7: Single, born 1956-01-15, retired at 70 in 2026, Traditional IRA
   * only, Social Security 1,666.67 a month, spending 4,166.67 a month.
   * 2026 (10 months): Social Security S = 16,666.70, need after tax
   * 41,666.70 − 16,666.70 = 25,000.00. Deduction 16,100 + 2,050 = 18,150.
   * Draw W: provisional W + 8,333.35 > 34,000, so taxable SS =
   * 0.85(W + 8,333.35 − 34,000) + 4,500 = 0.85W − 17,316.6525; taxable
   * income 1.85W − 35,466.6525, past 12,400, so tax = 1,240 +
   * 0.12(1.85W − 47,866.6525) = 0.222W − 4,503.9983. W − tax = 25,000:
   * W = 20,496.0017 / 0.778 = 26,344.48; tax 1,344.48; taxable SS
   * 5,076.15. (On 2027's tables, what the engine gives today: deduction
   * 18,700, all of taxable income in 2027's 12,800-wide 10% band.)
   */
  describe("tyr/H7-2026 [TAX-23]", () => {
    const row = projectionOf(householdNamed(LEDGER_HOUSEHOLDS, "el-h7"));
    xfail({
      id: "tyr/H7-2026 [TAX-23]",
      todo: TODO,
      run: () => taxFigures(row, 2026),
      expected: {
        standardDeduction: 18_150,
        totalTraditionalWithdrawal: 26_344.48,
        taxCost: 1_344.48,
        taxableSS: 5_076.15,
      },
      today: {
        standardDeduction: 18_700,
        totalTraditionalWithdrawal: 26_255.63,
        taxCost: 1_255.63,
        taxableSS: 5_000.63,
      },
      tolerance: 0.01,
    });
    // The 2027 row already reads 2027: 16,600 + 2,100 + the 6,000 senior
    // deduction (2026's MAGI is known by then and under 75,000).
    it("tyr/H7-2027 [TAX-23] the 2027 row reads 2027's deduction", async () => {
      cents((await taxFigures(row, 2027)).standardDeduction, 24_700);
    });
  });

  /**
   * H3: MFJ, born 1954 and 1960 (72 and 66 in 2026, both 65+), Social
   * Security 2,833.33 and 1,833.33 a month, spending 9,166.67 a month.
   * 2026 (10 months): S = 46,666.60, need after tax 91,666.70 − 46,666.60
   * = 45,000.10. Deduction 32,200 + 2 × 1,650 = 35,500. Taxable SS =
   * 0.85(W + 23,333.30 − 44,000) + 6,000 = 0.85W − 11,566.695; taxable
   * income 1.85W − 47,066.695, past 24,800, so tax = 2,480 +
   * 0.12(1.85W − 71,866.695) = 0.222W − 6,144.0034. W − tax = 45,000.10:
   * W = 38,856.0966 / 0.778 = 49,943.57; tax 4,943.47; taxable SS
   * 30,885.34. (Today, on 2027's: deduction 36,600, 10% band 25,600.)
   */
  describe("tyr/H3-2026 [TAX-23]", () => {
    const row = projectionOf(householdNamed(LEDGER_HOUSEHOLDS, "el-h3"));
    xfail({
      id: "tyr/H3-2026 [TAX-23]",
      todo: TODO,
      run: () => taxFigures(row, 2026),
      expected: {
        standardDeduction: 35_500,
        totalTraditionalWithdrawal: 49_943.57,
        taxCost: 4_943.47,
        taxableSS: 30_885.34,
      },
      today: {
        standardDeduction: 36_600,
        totalTraditionalWithdrawal: 49_753.34,
        taxCost: 4_753.24,
        taxableSS: 30_723.64,
      },
      tolerance: 0.01,
    });
  });

  /**
   * Worksheet H1: Single, 26, a 401(k) at 6% of 58,000; limit growth 2%.
   * The 401(k) slot's IRS limit: 2026 24,500 (Notice 2025-67), 2027
   * 25,500 (Notice 2026-66), 2028 25,500 × 1.02 = 26,010.
   */
  describe("tyr/WS1-limits [LIM-27]", () => {
    const row = projectionOf(householdNamed(REVIEWED_HOUSEHOLDS, "ws-h1"));
    const limitIn = async (year: number) => {
      const slots = (await row(year)).slots;
      expect(Array.isArray(slots), `${year}: slots`).toBe(true);
      // The worksheet's one limited payroll account; the IRA slot follows.
      const slot: unknown = Array.isArray(slots) ? slots[0] : undefined;
      if (!slot || typeof slot !== "object" || !("irsLimit" in slot))
        throw new Error(`${year}: no first slot`);
      return Number(slot.irsLimit);
    };
    xfail({
      id: "tyr/WS1-limits [LIM-27]",
      todo: TODO,
      run: async () => ({
        y2026: await limitIn(2026),
        y2027: await limitIn(2027),
        y2028: await limitIn(2028),
      }),
      expected: { y2026: 24_500, y2027: 25_500, y2028: 26_010 },
      today: { y2026: 25_500, y2027: 26_010, y2028: 26_530.2 },
    });
  });
});
