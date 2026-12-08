/**
 * investments.computeYearReturnRanges: the Simulation's range of one year's
 * return for the comparison table, or the reason the Simulation can't give one.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { createTestCallerFor } from "./setup";
import { investmentsRouter } from "@/server/routers/investments";

const createTestCaller = createTestCallerFor({
  investments: investmentsRouter,
});

describe("computeYearReturnRanges", () => {
  let ctx: Awaited<ReturnType<typeof createTestCaller>>;
  beforeAll(async () => {
    ctx = await createTestCaller();
    ctx.db
      .insert(sqliteSchema.people)
      .values({
        name: "Alex Example",
        dateOfBirth: "1990-06-15",
        isPrimaryUser: true,
      })
      .run();
  });
  afterAll(() => ctx.cleanup());

  it("gives the ranges while the Simulation is configured, and the reason once it isn't", async () => {
    const input = { preset: "default" as const, years: [2030, 2040] };
    const before = await ctx.caller.investments.computeYearReturnRanges(input);
    expect(before.notConfigured).toBeNull();
    expect(before.presetLabel).toEqual(expect.any(String));
    expect(before.ranges).toHaveLength(2);

    ctx.db.update(sqliteSchema.assetClassParams).set({ isActive: false }).run();
    const after = await ctx.caller.investments.computeYearReturnRanges(input);
    expect(after).toEqual({
      presetLabel: null,
      ranges: [],
      notConfigured: "no_asset_classes",
    });
  });

  it("names a missing primary person", async () => {
    ctx.db.update(sqliteSchema.assetClassParams).set({ isActive: true }).run();
    ctx.db.update(sqliteSchema.people).set({ isPrimaryUser: false }).run();
    const r = await ctx.caller.investments.computeYearReturnRanges({
      preset: "default",
      years: [2030],
    });
    expect(r.notConfigured).toBe("no_primary_person");
  });
});
