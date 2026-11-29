/**
 * Property tests over households drawn from config (every status a
 * projection files as, one or two people), and metamorphic properties: a
 * change to one input moves the result one way only.
 *
 * Runs and seed as engine-invariants.test.ts: FAST_CHECK_NUM_RUNS (default
 * 50; `pnpm test:stress` 200, the nightly job 1,000) and FAST_CHECK_SEED
 * (default 1; "random" explores).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { calculateProjection } from "@/lib/pure/engine";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import {
  arbitraryHousehold,
  arbitraryInput,
} from "../fixtures/engine-arbitraries";

const NUM_RUNS = parseInt(process.env.FAST_CHECK_NUM_RUNS ?? "50", 10);
const SEED_SETTING = process.env.FAST_CHECK_SEED ?? "1";
if (SEED_SETTING !== "random")
  fc.configureGlobal({ seed: Number(SEED_SETTING) });
const EPSILON = 0.011; // a cent, plus float dust

/** The balance of all accounts at the end of the projection's last year. */
function endBalance(input: ProjectionInput): number {
  const last = calculateProjection(input).projectionByYear.at(-1);
  if (!last) throw new Error("the projection has no years");
  return last.allAccountsBalance;
}

describe("households from config: any filing status, one or two people", () => {
  it("no tax bucket goes negative", () => {
    fc.assert(
      fc.property(arbitraryHousehold(), (input) => {
        for (const year of calculateProjection(input).projectionByYear) {
          for (const balance of Object.values(year.balanceByTaxType))
            expect(balance).toBeGreaterThanOrEqual(-EPSILON);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("taxable Social Security is between 0 and 85% of it (IRC 86(a)(2))", () => {
    fc.assert(
      fc.property(arbitraryHousehold(), (input) => {
        for (const year of calculateProjection(input).projectionByYear) {
          if (year.phase !== "decumulation") continue;
          expect(year.taxableSS).toBeGreaterThanOrEqual(-EPSILON);
          expect(year.taxableSS).toBeLessThanOrEqual(
            year.ssIncome * 0.85 + EPSILON,
          );
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("a withdrawal's tax is between 0 and the withdrawal", () => {
    fc.assert(
      fc.property(arbitraryHousehold(), (input) => {
        for (const year of calculateProjection(input).projectionByYear) {
          if (year.phase !== "decumulation") continue;
          expect(year.taxCost).toBeGreaterThanOrEqual(-EPSILON);
          // Tax on Social Security is owed apart from any withdrawal.
          expect(year.taxCost - year.ssTaxCost).toBeLessThanOrEqual(
            year.totalWithdrawal + EPSILON,
          );
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("metamorphic properties", () => {
  it("a larger Retirement budget never leaves more at the end", () => {
    fc.assert(
      fc.property(
        arbitraryInput(),
        fc.integer({ min: 1_000, max: 40_000 }),
        (input, more) => {
          const larger = {
            ...input,
            decumulationAnnualExpenses: input.decumulationAnnualExpenses + more,
          };
          expect(endBalance(larger)).toBeLessThanOrEqual(
            endBalance(input) + EPSILON,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("a higher return never leaves less at the end", () => {
    fc.assert(
      fc.property(
        arbitraryInput(),
        fc.double({ min: 0.001, max: 0.03, noNaN: true }),
        (input, more) => {
          const higher = {
            ...input,
            returnRates: input.returnRates.map((r) => ({
              ...r,
              rate: r.rate + more,
            })),
          };
          expect(endBalance(higher)).toBeGreaterThanOrEqual(
            endBalance(input) - EPSILON,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
