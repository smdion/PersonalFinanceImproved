import { describe, it, expect } from "vitest";
import { computeRmdSmoothingTargets } from "@/lib/pure/engine/rmd-smoothing";
import type {
  RmdSmoothingInput,
  RmdSmoothingPersonInput,
} from "@/lib/pure/engine/rmd-smoothing";

function person(
  overrides: Partial<RmdSmoothingPersonInput> = {},
): RmdSmoothingPersonInput {
  return {
    personId: 1,
    currentAge: 60,
    rmdStartAge: 73,
    personTraditionalBalance: 500000,
    ...overrides,
  };
}

function baseInput(
  overrides: Partial<RmdSmoothingInput> = {},
): RmdSmoothingInput {
  return {
    enabled: true,
    people: [person()],
    spouses: new Map(),
    householdTraditionalBalance: 500000,
    householdAge: 60,
    returnRateMap: new Map([[0, 0.05]]), // flat 5% for every age (fallback)
    traditionalShare: 0.5, // half the Retirement money is Traditional
    currentProjectedAnnualSpendingNeed: 80000,
    inflationRate: 0,
    postRetirementRaise: 0.02,
    ...overrides,
  };
}

describe("computeRmdSmoothingTargets", () => {
  it("sizes the future RMD with Table II when the spouse will be over 10 years younger at RMD age", () => {
    // Owner 70, first RMD at 73 (3 years on). A spouse 59 now is 62 then:
    // 11 years younger, so the divisor is Table II 73/62 = 27.2, not Table
    // III's 26.5. A larger divisor tolerates a larger balance: less to
    // convert. A spouse 60 now (63 then, exactly 10 years) leaves Table III.
    const at = (spouses: Map<number, number>) =>
      computeRmdSmoothingTargets(
        baseInput({
          people: [
            person({
              currentAge: 70,
              rmdStartAge: 73,
              personTraditionalBalance: 10_000_000,
            }),
          ],
          spouses,
          householdTraditionalBalance: 10_000_000,
        }),
      );
    const uniform = at(new Map());
    const joint = at(new Map([[1, 59]]));
    expect(uniform.householdSmoothingTarget).toBeGreaterThan(0);
    expect(joint.householdSmoothingTarget).toBeLessThan(
      uniform.householdSmoothingTarget,
    );
    expect(at(new Map([[1, 60]]))).toEqual(uniform);
  });

  it("reads a younger spouse's years at the household's ages, the keys the rate map uses", () => {
    // The household (primary) is 55; the spouse is 48. The map is keyed by the
    // household's age and starts at 55, as a Simulation trial's map does. The
    // spouse's next year is the household's 56, never age 49 (which threw
    // "No return rate configured for age 49").
    const spouse = person({
      personId: 2,
      currentAge: 48,
      personTraditionalBalance: 5_000_000,
    });
    const input = baseInput({
      people: [spouse],
      householdAge: 55,
      householdTraditionalBalance: 5_000_000,
    });
    const flat = computeRmdSmoothingTargets({
      ...input,
      returnRateMap: new Map([[55, 0.05]]),
    });
    expect(flat.householdSmoothingTarget).toBeGreaterThan(0);
    expect(flat).toEqual(computeRmdSmoothingTargets(input));
    // A rate change at household age 60 applies to the spouse's year at 53.
    const stepped = computeRmdSmoothingTargets({
      ...input,
      returnRateMap: new Map([
        [55, 0.05],
        [60, 0.0],
      ]),
    });
    expect(stepped.householdSmoothingTarget).toBeLessThan(
      flat.householdSmoothingTarget,
    );
  });

  it("returns an all-zero result when disabled", () => {
    const result = computeRmdSmoothingTargets(baseInput({ enabled: false }));
    expect(result.householdSmoothingTarget).toBe(0);
    expect(result.byPerson).toEqual([]);
  });

  it("returns an all-zero result when no people are supplied", () => {
    const result = computeRmdSmoothingTargets(baseInput({ people: [] }));
    expect(result.householdSmoothingTarget).toBe(0);
  });

  it("skips a person already at or past RMD age", () => {
    const result = computeRmdSmoothingTargets(
      baseInput({ people: [person({ currentAge: 73, rmdStartAge: 73 })] }),
    );
    expect(result.byPerson).toEqual([]);
  });

  it("skips a person with no Traditional balance", () => {
    const result = computeRmdSmoothingTargets(
      baseInput({ people: [person({ personTraditionalBalance: 0 })] }),
    );
    expect(result.byPerson).toEqual([]);
  });

  it("produces a positive target for a person whose projected future RMD would exceed spending need", () => {
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            currentAge: 70,
            rmdStartAge: 73,
            // Large enough that even after 3 years of estimated
            // withdrawal + modest growth, the projected balance clears
            // what the (much smaller) projected spending need would
            // imply as a target RMD-driving balance -- regardless of the
            // exact IRS factor at 73.
            personTraditionalBalance: 10_000_000,
          }),
        ],
        householdTraditionalBalance: 10_000_000,
      }),
    );
    expect(result.byPerson).toHaveLength(1);
    expect(result.byPerson[0]!.thisYearSmoothingTarget).toBeGreaterThan(0);
    expect(result.householdSmoothingTarget).toBe(
      result.byPerson[0]!.thisYearSmoothingTarget,
    );
  });

  it("returns zero when the projected future RMD already lands at or under spending need", () => {
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            currentAge: 72,
            rmdStartAge: 73,
            personTraditionalBalance: 10000, // tiny balance, one year out
          }),
        ],
        householdTraditionalBalance: 10000,
      }),
    );
    expect(result.byPerson).toEqual([]);
    expect(result.householdSmoothingTarget).toBe(0);
  });

  it("floors the forward-projected balance at 0 instead of going negative when estimated withdrawals exceed growth", () => {
    // Small balance, large spending need relative to it, long horizon --
    // the balance should deplete to 0 well before rmdStartAge, not go
    // negative, and therefore produce zero target (nothing left to force
    // an RMD from).
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            currentAge: 55,
            rmdStartAge: 73,
            personTraditionalBalance: 50000,
          }),
        ],
        householdTraditionalBalance: 50000,
        traditionalShare: 1, // all Traditional -- aggressive drawdown
        currentProjectedAnnualSpendingNeed: 100000,
      }),
    );
    expect(result.byPerson).toEqual([]);
  });

  it("computes independent targets for a two-person household with different ages/balances/shares", () => {
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            personId: 1,
            currentAge: 68,
            rmdStartAge: 73,
            personTraditionalBalance: 7_500_000,
          }),
          person({
            personId: 2,
            currentAge: 65,
            rmdStartAge: 75,
            personTraditionalBalance: 2_500_000,
          }),
        ],
        householdTraditionalBalance: 10_000_000,
      }),
    );
    expect(result.byPerson.length).toBeGreaterThan(0);
    const person1 = result.byPerson.find((p) => p.personId === 1);
    const person2 = result.byPerson.find((p) => p.personId === 2);
    // Person 1 has 3x the balance and less time -- their target, if
    // present, should not simply mirror person 2's.
    if (person1 && person2) {
      expect(person1.thisYearSmoothingTarget).not.toBe(
        person2.thisYearSmoothingTarget,
      );
    }
    const sum = result.byPerson.reduce(
      (s, p) => s + p.thisYearSmoothingTarget,
      0,
    );
    expect(result.householdSmoothingTarget).toBeCloseTo(sum, 2);
  });

  it("follows the structural Traditional share with no cliff at 0 (Q-smoothing (1))", () => {
    // Owner Q-smoothing (1), 2026-11-24: the share is the household's
    // structural Traditional share of its Retirement money, not this
    // year's draw mix, so a $0.00 vs $0.01 Traditional draw can't switch
    // the target between 0 and about balance ÷ years left. At share 0
    // nothing is drawn or tolerated: 5,000,000 × 1.05² = 5,512,500 at RMD
    // age, ÷ 3 years = 1,837,500.00. A share near 0 lands on the same
    // cent; it was a cliff when the share came from the draw.
    const at = (traditionalShare: number) =>
      computeRmdSmoothingTargets(
        baseInput({
          people: [
            person({
              currentAge: 70,
              rmdStartAge: 73,
              personTraditionalBalance: 5_000_000,
            }),
          ],
          householdTraditionalBalance: 5_000_000,
          traditionalShare,
        }),
      ).householdSmoothingTarget;
    expect(at(0)).toBe(1_837_500);
    expect(at(1e-9)).toBe(1_837_500);
  });

  // Hand-computed dollar assertion -- every
  // other test in this file only checks direction (>0, not-equal), which
  // is exactly why two real math bugs (targetBalanceAtRmdAge missing the
  // traditionalShare/personShare scale factors, and the
  // forward loop running one year past the prior-year-end balance the
  // RMD formula actually uses) shipped past a fully green suite. This
  // test hand-computes the exact expected value against the documented
  // formula so a regression of either bug fails loudly.
  it("matches a hand-computed dollar target for a single person, single-share household", () => {
    // currentAge=70, rmdStartAge=73 -> loop runs ages 71,72 ONLY (stops
    // one year short of rmdStartAge -- prior-year-end balance).
    // personShare = 1 (household balance == person balance).
    // traditionalShare = 0.5.
    // personAvgAnnualTraditionalWithdrawal = 80000 * 0.5 * 1 = 40000.
    //
    // balance: 5,000,000
    //   age 71: 5,000,000*1.05 - 40000 = 5,210,000
    //   age 72: 5,210,000*1.05 - 40000 = 5,430,500  <- projectedBalanceAtRmdAge
    // futureSpendingNeed: 80000
    //   age 71: 80000*1.02 = 81,600
    //   age 72: 81,600*1.02 = 83,232
    // factor(73) = 26.5 (UNIFORM_LIFETIME_TABLE)
    // targetBalanceAtRmdAge = 83,232 * 0.5 * 1 * 26.5 = 1,102,824
    // excessToConvert = 5,430,500 - 1,102,824 = 4,327,676
    // thisYearSmoothingTarget = 4,327,676 / 3 years = 1,442,558.666... -> 1,442,558.67
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            currentAge: 70,
            rmdStartAge: 73,
            personTraditionalBalance: 5_000_000,
          }),
        ],
        householdTraditionalBalance: 5_000_000,
      }),
    );
    expect(result.byPerson).toHaveLength(1);
    expect(result.byPerson[0]!.thisYearSmoothingTarget).toBeCloseTo(
      1442558.67,
      2,
    );
    expect(result.householdSmoothingTarget).toBeCloseTo(1442558.67, 2);
  });

  it("scales down correctly for a person who is only a fraction of the household's Traditional balance (personShare regression guard)", () => {
    // Same household-level inputs as the hand-computed test above, but
    // this person is only 40% of the household's Traditional balance
    // (personTraditionalBalance=2,000,000 vs householdTraditionalBalance=
    // 5,000,000) -- personShare=0.4. Both the withdrawal-estimate term AND
    // targetBalanceAtRmdAge must scale by the SAME personShare, or the
    // two sides of the excess-to-convert subtraction stop being
    // comparable (the bug this guards against: targetBalanceAtRmdAge
    // omitted personShare entirely, comparing this person's balance
    // against the WHOLE household's tolerable RMD).
    //
    // personAvgAnnualTraditionalWithdrawal = 80000*0.5*0.4 = 16,000
    // balance: 2,000,000
    //   age 71: 2,000,000*1.05 - 16000 = 2,084,000
    //   age 72: 2,084,000*1.05 - 16000 = 2,172,200 <- projectedBalanceAtRmdAge
    // futureSpendingNeed same as above: 83,232
    // targetBalanceAtRmdAge = 83,232 * 0.5 * 0.4 * 26.5 = 441,129.6
    // excessToConvert = 2,172,200 - 441,129.6 = 1,731,070.4
    // thisYearSmoothingTarget = 1,731,070.4 / 3 = 577,023.4666... -> 577,023.47
    const result = computeRmdSmoothingTargets(
      baseInput({
        people: [
          person({
            currentAge: 70,
            rmdStartAge: 73,
            personTraditionalBalance: 2_000_000,
          }),
        ],
        householdTraditionalBalance: 5_000_000,
      }),
    );
    expect(result.byPerson).toHaveLength(1);
    expect(result.byPerson[0]!.thisYearSmoothingTarget).toBeCloseTo(
      577023.47,
      2,
    );
  });
});
