/**
 * routeRmdFirst: the year's RMD counts toward the target first (decision D1,
 * UD-04). The mode routes only what's left, inside the bracket room the RMD
 * leaves; an RMD above the target is drawn only up to the target here (what
 * it needs past that, rmd-step.ts adds after routing).
 */
import { describe, expect, it } from "vitest";
import { routeForMode } from "@/lib/pure/engine/withdrawal-routing";
import { routeRmdFirst } from "@/lib/pure/engine/withdrawal-routing/rmd-first";
import type { DecumulationSlot } from "@/lib/pure/engine/types";
import type { AccountCategory } from "@/lib/config/account-types";
import {
  makeAccountBalances,
  makeDecumulationConfig,
  TEST_BRACKETS,
} from "../fixtures/engine-fixtures";
import { noHeldRanking, noPortfolioMoney } from "../fixtures/no-held-ledger";
import { shippedTaxTables } from "../../helpers/tax-data";

const balances = makeAccountBalances({
  preTax: 1_000_000,
  taxFree: 1_000_000,
  hsa: 0,
  afterTax: 0,
  afterTaxBasis: 0,
});
const info = {
  taxBrackets: TEST_BRACKETS,
  rothBracketTarget: 0.12,
  taxableSS: 0,
  ltcgBrackets: shippedTaxTables().ltcgBrackets,
  filingStatus: "MFJ" as const,
  ranking: noHeldRanking(balances, 2030),
};
const config = makeDecumulationConfig({
  withdrawalRoutingMode: "bracket_filling",
});
const rmd = (...parts: [AccountCategory, number][]): DecumulationSlot[] =>
  parts.map(([category, amount]) => ({
    category,
    withdrawal: amount,
    traditionalWithdrawal: amount,
    rothWithdrawal: 0,
    cappedByAccount: false,
    cappedByTaxType: false,
    remainingNeed: 0,
  }));
const route = (floor: DecumulationSlot[], target: number) =>
  routeRmdFirst(
    floor,
    target,
    config,
    balances,
    info,
    undefined,
    noPortfolioMoney(),
  );
const sum = (
  r: { slots: DecumulationSlot[] },
  key: "traditionalWithdrawal" | "rothWithdrawal" | "withdrawal",
) => r.slots.reduce((t, s) => t + s[key], 0);
/** Routing alone: the 12% room bracket filling fills with Traditional. */
const alone = routeForMode(
  150_000,
  config,
  balances,
  info,
  undefined,
  noPortfolioMoney(),
);
const room = sum(alone, "traditionalWithdrawal");

describe("routeRmdFirst", () => {
  it("with no RMD, routes as routeForMode does", () => {
    expect(route([], 150_000)).toEqual(alone);
  });

  it("an RMD inside the bracket room counts toward it, not on top", () => {
    const r = route(rmd(["ira", room / 2]), 150_000);
    expect(room).toBeGreaterThan(0);
    expect(sum(r, "traditionalWithdrawal")).toBeCloseTo(room, 2);
    expect(sum(r, "withdrawal")).toBeCloseTo(150_000, 2);
  });

  it("an RMD past the bracket room: Traditional is the RMD, the rest covers what's left", () => {
    const r = route(rmd(["ira", room + 20_000]), 150_000);
    expect(sum(r, "traditionalWithdrawal")).toBeCloseTo(room + 20_000, 2);
    expect(sum(r, "rothWithdrawal")).toBeCloseTo(150_000 - room - 20_000, 2);
    // The room reported is the year's, with the RMD inside it, not in the
    // other taxable income.
    expect(alone.bracketRoom!.traditionalCap).toBeGreaterThan(0);
    expect(r.bracketRoom).toEqual(alone.bracketRoom);
  });

  it("an RMD above the target is drawn to the target only, by category share, to the cent", () => {
    const r = route(rmd(["ira", 120_000], ["401k", 80_000]), 100_000.01);
    const drawn = r.slots.filter((s) => s.withdrawal > 0);
    expect(
      Object.fromEntries(
        drawn.map((s) => [s.category, s.traditionalWithdrawal]),
      ),
    ).toEqual({ ira: 60_000.01, "401k": 40_000 });
    expect(sum(r, "withdrawal")).toBeCloseTo(100_000.01, 2);
  });
});
