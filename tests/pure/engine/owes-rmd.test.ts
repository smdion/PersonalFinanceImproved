/**
 * owesRmdIn: the still-working exception (IRC 401(a)(9)(C)(i)(II); Treas.
 * Reg. § 1.401(a)(9)-2(b)). An employer plan of the job still worked waits
 * for the owner's separation year and owes from it; an IRA never waits.
 * Self-derived; ret/RR10-W2 and ret/RET05-1 answer-key it in the engine.
 */
import { describe, expect, it } from "vitest";
import { owesRmdIn } from "@/lib/pure/engine/projection-year-handlers/helpers";
import type { RuleOf55Status } from "@/lib/pure/accounts/account-balances.types";

const active: RuleOf55Status = {
  eligible: false,
  separationYear: null,
  source: "active",
  knownFutureSeparationYear: null,
};

describe("owesRmdIn", () => {
  it("an account with no Rule of 55 status (an IRA) owes every year", () => {
    expect(owesRmdIn({ ownerRetirementYear: 2031 }, 2026)).toBe(true);
  });

  it("the plan of a job still worked waits until the retirement year, and owes from it", () => {
    const plan = { ruleOf55: active, ownerRetirementYear: 2031 };
    expect(owesRmdIn(plan, 2030)).toBe(false);
    expect(owesRmdIn(plan, 2031)).toBe(true);
  });

  it("a job known to end earlier owes from that year", () => {
    const plan = {
      ruleOf55: { ...active, knownFutureSeparationYear: 2028 },
      ownerRetirementYear: 2031,
    };
    expect(owesRmdIn(plan, 2027)).toBe(false);
    expect(owesRmdIn(plan, 2028)).toBe(true);
  });

  it("a plan already separated from owes", () => {
    const separated: RuleOf55Status = {
      eligible: true,
      separationYear: 2020,
      source: "derived",
      knownFutureSeparationYear: null,
    };
    const plan = { ruleOf55: separated, ownerRetirementYear: 2031 };
    expect(owesRmdIn(plan, 2026)).toBe(true);
  });

  it("with no separation year known, the owner separates in the year asked about", () => {
    expect(owesRmdIn({ ruleOf55: active }, 2026)).toBe(true);
  });
});
