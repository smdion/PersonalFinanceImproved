import { describe, it, expect } from "vitest";
import { recommendationsFromRothIra } from "@/lib/pure/advice/recommendations-roth";
import { buildRothIraView } from "@/lib/pure/contributions/roth-ira";

// Fictional range (the filing status only names it here).
const view = (
  magi: number,
  preTax = 0,
  hasEmployerPlan = true,
  rothRoute: "direct" | "backdoor" | null = null,
  filingStatus = "MFJ",
) =>
  buildRothIraView({
    rothIra: {
      filingStatus,
      phaseOut: { start: 200_000, end: 210_000 },
      spouses: [],
      people: [
        {
          personId: 7,
          name: "Ann",
          compensation: 180_000,
          iraLimit: 7000,
          hasEmployerPlan,
          iraRoom: null,
          rothRoute,
        },
      ],
    },
    wageAgi: magi,
    investmentIncome: 0,
    preTaxIraByPerson: preTax ? [{ personId: 7, amount: preTax }] : [],
    otherIraByPerson: [{ personId: 7, amount: 0 }],
    marginOverride: null,
  });
const recs = (
  v: ReturnType<typeof view> | null,
  taxYear: number,
  today: string,
) => recommendationsFromRothIra(v, taxYear, today);

describe("recommendationsFromRothIra", () => {
  it("nothing when direct is fine, or no view/verdict", () => {
    expect(recs(view(150_000, 5000), 2026, "2026-11-01")).toEqual([]);
    expect(recs(null, 2026, "2026-11-01")).toEqual([]);
  });

  it("backdoor: one Roth item; pro-rata per person with pre-tax IRA money", () => {
    const r = recs(view(220_000, 5000), 2026, "2026-11-01");
    expect(r.map((x) => x.id)).toEqual(["rothIra", "proRata:7"]);
    expect(r[0]!.action).toBe(
      "Use the backdoor Roth — income is over the Roth IRA limit",
    );
    expect(r[1]!.action).toMatch(/Roll Ann's \$5,000 .*workplace plan/);
  });

  it("names the household's own filing status — no hedge about another one", () => {
    const mfj = recs(view(220_000), 2026, "2026-11-01")[0]!;
    expect(mfj.context).toMatch(
      /Married filing jointly: 2026 income \(MAGI\) about \$220,000, phase-out \$200,000–\$210,000/,
    );
    expect(mfj.context).not.toMatch(/separately/);
    const single = recs(
      view(220_000, 0, true, null, "Single"),
      2026,
      "2026-11-01",
    )[0]!;
    expect(single.context).toMatch(/^.*Single: 2026 income/);
    expect(single.context).not.toMatch(/MFJ|jointly|separately/);
  });

  it("the action is one short line; the how goes under it", () => {
    for (const route of [null, "direct"] as const)
      for (const magi of [205_000, 220_000]) {
        const r = recs(view(magi, 0, true, route), 2026, "2026-11-01")[0]!;
        expect(r.action.length).toBeLessThanOrEqual(80);
        expect(r.context).toMatch(/Backdoor: a non-deductible traditional IRA/);
      }
  });

  it("no workplace plan: pro-rata is a warning, not a roll-in suggestion", () => {
    const r = recs(view(220_000, 5000, false), 2026, "2026-11-01");
    expect(r[1]!.action).not.toMatch(/workplace plan/);
    expect(r[1]!.action).toMatch(/mostly taxable/);
    expect(r[1]!.context).toMatch(/Pro-rata rule/);
  });

  it("too close, nothing contributed yet: wait for the year's income or use the backdoor; no pro-rata item without pre-tax IRA money", () => {
    const r = recs(view(205_000), 2026, "2026-11-01");
    expect(r).toHaveLength(1);
    expect(r[0]!.action).toBe(
      "Use the backdoor Roth — income is inside the Roth IRA phase-out",
    );
    expect(r[0]!.context).toMatch(
      /Or wait until the year's income is final .*allowed directly today: Ann \$3,500/,
    );
  });

  it("too close and contributing directly: act now — excess risk, the backdoor, the direct amount allowed", () => {
    const r = recs(view(205_000, 0, true, "direct"), 2026, "2026-11-01");
    expect(r).toHaveLength(1);
    expect(r[0]!.action).toBe(
      "Switch Ann to the backdoor Roth — income is inside the Roth IRA phase-out",
    );
    expect(r[0]!.context).toMatch(
      /Staying direct\? Allowed today: Ann \$3,500; .*recharacterize anything over/,
    );
  });

  // Pre-tax IRA money makes a backdoor conversion mostly taxable (pro-rata), so the
  // backdoor is no fix for its owner.
  it("too close, contributing directly with pre-tax IRA money: stay direct, no backdoor switch", () => {
    const r = recs(view(205_000, 100_000, true, "direct"), 2026, "2026-11-01");
    expect(r.map((x) => x.id)).toEqual(["rothIra", "proRata:7"]);
    expect(r[0]!.action).toBe(
      "Keep Ann direct — income is inside the Roth IRA phase-out",
    );
    expect(r[0]!.context).not.toMatch(/to Backdoor/);
    expect(r[0]!.context).toMatch(
      /Allowed today: Ann \$3,500; .*recharacterize anything over/,
    );
    expect(r[0]!.context).toMatch(/mostly taxable \(pro-rata rule\)/);
  });

  it("too close, nothing contributed yet, pre-tax IRA money: wait for the year's income, not the backdoor", () => {
    const r = recs(view(205_000, 100_000), 2026, "2026-11-01");
    expect(r[0]!.action).toBe(
      "Wait for the year's final income — income is inside the Roth IRA phase-out",
    );
    expect(r[0]!.context).not.toMatch(/use the backdoor/i);
    expect(r[0]!.context).toMatch(/allowed directly today: Ann \$3,500/);
    expect(r[0]!.context).toMatch(/mostly taxable \(pro-rata rule\)/);
  });

  it("direct is fine but the backdoor is used with pre-tax IRA money: contribute directly, no roll-in item", () => {
    const r = recs(
      view(150_000, 100_000, true, "backdoor"),
      2026,
      "2026-11-01",
    );
    expect(r.map((x) => x.id)).toEqual(["rothIra"]);
    expect(r[0]!.action).toBe(
      "Switch Ann to direct Roth IRA contributions — the backdoor is mostly taxable",
    );
    expect(r[0]!.context).toMatch(/"Gets to the Roth" to Direct/);
    expect(r[0]!.focus).toEqual({ topic: "contributionElections" });
  });

  it("too close, two direct contributors, one with pre-tax IRA money: only the other switches", () => {
    const person = (personId: number, name: string) => ({
      personId,
      name,
      compensation: 100_000,
      iraLimit: 7000,
      hasEmployerPlan: true,
      iraRoom: null,
      rothRoute: "direct" as const,
    });
    const v = buildRothIraView({
      rothIra: {
        filingStatus: "MFJ",
        phaseOut: { start: 200_000, end: 210_000 },
        spouses: [7, 8],
        people: [person(7, "Ann"), person(8, "Bob")],
      },
      wageAgi: 205_000,
      investmentIncome: 0,
      preTaxIraByPerson: [{ personId: 7, amount: 100_000 }],
      otherIraByPerson: [
        { personId: 7, amount: 0 },
        { personId: 8, amount: 0 },
      ],
      marginOverride: null,
    });
    const r = recs(v, 2026, "2026-11-01");
    expect(r[0]!.action).toBe(
      "Switch Bob to the backdoor Roth — income is inside the Roth IRA phase-out",
    );
    expect(r[0]!.context).toMatch(/Ann: keep direct\. Pre-tax IRA money/);
  });

  it("already using the backdoor: nothing to decide, too close or over", () => {
    expect(
      recs(view(205_000, 0, true, "backdoor"), 2026, "2026-11-01"),
    ).toEqual([]);
    expect(
      recs(view(220_000, 0, true, "backdoor"), 2026, "2026-11-01"),
    ).toEqual([]);
  });

  it("over the limit but contributing directly: switch to the backdoor", () => {
    const r = recs(view(220_000, 0, true, "direct"), 2026, "2026-11-01");
    expect(r[0]!.action).toBe(
      "Switch Ann to the backdoor Roth — income is over the Roth IRA limit",
    );
    expect(r[0]!.context).toMatch(
      /"Gets to the Roth" to Backdoor.*recharacterized/,
    );
    // Go → lands where the route is set.
    expect(r[0]!.focus).toEqual({ topic: "contributionElections" });
    // Nobody contributing directly: the Roth IRA check.
    expect(recs(view(220_000), 2026, "2026-11-01")[0]!.focus).toEqual({
      topic: "rothIra",
    });
  });

  it("too close on the backdoor with pre-tax IRA money: switch to direct; rolling in stays the other way", () => {
    const r = recs(view(205_000, 5000, true, "backdoor"), 2026, "2026-11-01");
    expect(r.map((x) => x.id)).toEqual(["rothIra", "proRata:7"]);
    expect(r[0]!.action).toBe(
      "Switch Ann to direct Roth IRA contributions — the backdoor is mostly taxable",
    );
    expect(r[0]!.context).toMatch(
      /"Gets to the Roth" to Direct.*Allowed today: Ann \$3,500; .*recharacterize anything over/,
    );
  });

  it("this year: now in Q4, soon before", () => {
    expect(recs(view(220_000), 2026, "2026-10-01")[0]!.urgency).toBe("now");
    expect(recs(view(220_000), 2026, "2026-09-30")[0]!.urgency).toBe("soon");
  });

  it("last year: now until the filing deadline, no pro-rata (its Dec 31 passed), nothing after", () => {
    const r = recs(view(220_000, 5000), 2026, "2027-03-01");
    expect(r.map((x) => x.id)).toEqual(["rothIra"]);
    expect(r[0]!.urgency).toBe("now");
    expect(r[0]!.context).toMatch(/2026 filing deadline/);
    expect(recs(view(220_000), 2026, "2027-04-16")).toEqual([]);
    expect(recs(view(220_000), 2025, "2027-03-01")).toEqual([]);
  });

  it("a future year: soon", () => {
    expect(recs(view(220_000), 2027, "2026-11-01")[0]!.urgency).toBe("soon");
  });
});

describe("a backdoor deposit waiting to be converted", () => {
  const withPending = (
    preTax: number,
    pending: number,
    rothRoute: "direct" | "backdoor" | null,
    magi = 220_000,
  ) =>
    buildRothIraView({
      rothIra: {
        filingStatus: "MFJ",
        phaseOut: { start: 200_000, end: 210_000 },
        spouses: [],
        people: [
          {
            personId: 7,
            name: "Ann",
            compensation: 180_000,
            iraLimit: 7000,
            hasEmployerPlan: true,
            iraRoom: null,
            rothRoute,
          },
        ],
      },
      wageAgi: magi,
      investmentIncome: 0,
      preTaxIraByPerson: [{ personId: 7, amount: preTax }],
      pendingConversionByPerson: [{ personId: 7, amount: pending }],
      otherIraByPerson: [{ personId: 7, amount: 0 }],
      marginOverride: null,
    });

  it("is after-tax: no pro-rata warning for it", () => {
    const v = withPending(625.19, 625, "backdoor");
    expect(v.proRata).toEqual([]);
    expect(v.pendingConversion).toEqual([
      { personId: 7, name: "Ann", amount: 625 },
    ]);
    // Already going the backdoor route: nothing to do.
    expect(recommendationsFromRothIra(v, 2026, "2026-11-01")).toEqual([]);
  });

  it("older pre-tax money beside it still warns, for that amount only", () => {
    const v = withPending(5625, 625, "backdoor");
    expect(v.proRata[0]!.amount).toBe(5000);
  });

  it("someone not going the backdoor route: the deposit may be deductible, so it counts", () => {
    const v = withPending(5000, 5000, "direct");
    expect(v.pendingConversion).toEqual([]);
    expect(v.proRata[0]!.amount).toBe(5000);
  });

  it("told to go direct: recharacterize the deposit, don't convert it", () => {
    const v = withPending(107_000, 7000, "backdoor", 150_000);
    const r = recommendationsFromRothIra(v, 2026, "2026-11-01");
    expect(r[0]!.context).toMatch(
      /Don't convert this year's traditional IRA deposit \(Ann\): recharacterize it as a Roth IRA contribution/,
    );
  });

  it("told to go direct beside someone switching to the backdoor: the deposit note stays", () => {
    const person = (
      personId: number,
      name: string,
      rothRoute: "direct" | "backdoor",
    ) => ({
      personId,
      name,
      compensation: 100_000,
      iraLimit: 7000,
      hasEmployerPlan: true,
      iraRoom: null,
      rothRoute,
    });
    const v = buildRothIraView({
      rothIra: {
        filingStatus: "MFJ",
        phaseOut: { start: 200_000, end: 210_000 },
        spouses: [7, 8],
        people: [person(7, "Ann", "direct"), person(8, "Bob", "backdoor")],
      },
      wageAgi: 205_000,
      investmentIncome: 0,
      preTaxIraByPerson: [{ personId: 8, amount: 107_000 }],
      pendingConversionByPerson: [{ personId: 8, amount: 7000 }],
      otherIraByPerson: [
        { personId: 7, amount: 0 },
        { personId: 8, amount: 0 },
      ],
      marginOverride: null,
    });
    const r = recommendationsFromRothIra(v, 2026, "2026-11-01");
    expect(r[0]!.action).toMatch(/^Switch Ann to the backdoor Roth/);
    expect(r[0]!.context).toMatch(
      /Bob: switch to direct\. Don't convert this year's traditional IRA deposit \(Bob\)/,
    );
  });

  it("never more than a year's IRA contribution", () => {
    const v = withPending(20_000, 20_000, "backdoor");
    expect(v.pendingConversion[0]!.amount).toBe(7000);
    expect(v.proRata[0]!.amount).toBe(13_000);
  });
});
