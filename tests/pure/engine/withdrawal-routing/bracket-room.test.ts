import { describe, it, expect } from "vitest";
import { bracketRoomFor } from "@/lib/pure/engine/withdrawal-routing/bracket-room";
import { makeAccountBalances } from "../../fixtures/engine-fixtures";
import { noHeldRanking } from "../../fixtures/no-held-ledger";
import { readTaxData } from "../../../helpers/tax-data";
import type { WithholdingBracket } from "@/lib/pure/engine/tax-estimation";
import type { RouteBracketInfo } from "@/lib/pure/engine/withdrawal-routing/types";

const y2026 = readTaxData().years["2026"]!;
const singleTable = y2026.withholding.tables.Single!
  .standard as WithholdingBracket[];

/** Single 2026 at the 12% target: the band's gross top is 50,400 + 16,100 = 66,500. */
const info = (taxableSS: number): RouteBracketInfo => ({
  taxBrackets: singleTable,
  standardDeduction: 16_100,
  rothBracketTarget: 0.12,
  taxableSS,
  ltcgBrackets: {},
  ranking: noHeldRanking(makeAccountBalances(), 2026),
});

describe("bracketRoomFor", () => {
  it("gives the ceiling, the other taxable income measured against it and the room left", () => {
    expect(bracketRoomFor(info(15_000))).toEqual({
      incomeCeiling: 66_500,
      otherTaxableIncome: 15_000,
      traditionalCap: 51_500,
    });
  });

  it("clamps the room at 0 but keeps the other income whole", () => {
    expect(bracketRoomFor(info(80_000))).toEqual({
      incomeCeiling: 66_500,
      otherTaxableIncome: 80_000,
      traditionalCap: 0,
    });
  });

  it("has no ceiling or cap without a target", () => {
    const room = bracketRoomFor({ ...info(0), rothBracketTarget: undefined });
    expect(room.incomeCeiling).toBe(Infinity);
    expect(room.traditionalCap).toBe(Infinity);
  });
});
