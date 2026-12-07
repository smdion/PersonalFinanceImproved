/**
 * settings.irmaaBrackets.update keeps a tier's Part B/Part D split while its
 * parts still sum to its surcharge: an unchanged save of a shipped table stays
 * shipped (no `user` origin) with every split, a threshold edit keeps the
 * split, and a surcharge edit drops that tier's split.
 */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";
import { adminSession, createTestCallerFor } from "./setup";
import { settingsRouter } from "@/server/routers/settings";

const createTestCaller = createTestCallerFor({ settings: settingsRouter });

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

type Caller = Awaited<ReturnType<typeof createTestCaller>>["caller"];

async function withCaller(run: (caller: Caller) => Promise<void>) {
  const { caller, cleanup } = await createTestCaller(adminSession);
  try {
    await run(caller);
  } finally {
    cleanup();
  }
}

const find = async (caller: Caller) =>
  (await caller.settings.irmaaBrackets.list()).find(
    (r) => r.taxYear === 2026 && r.filingStatus === "Single",
  )!;

describe("settings.irmaaBrackets.update and the Part B/Part D split", () => {
  it("an unchanged save keeps the shipped origin and every split", () =>
    withCaller(async (caller) => {
      const row = await find(caller);
      expect(row.brackets[1]).toMatchObject({ partB: 2434.8, partD: 450 });
      await caller.settings.irmaaBrackets.update({
        id: row.id,
        taxYear: 2026,
        filingStatus: "Single",
        brackets: row.brackets,
      });
      const after = await find(caller);
      expect(after.origin).toBe(row.origin);
      expect(after.origin).not.toBe("user");
      expect(after.brackets).toEqual(row.brackets);
    }));

  it("a threshold edit keeps the split; a surcharge edit drops that tier's", () =>
    withCaller(async (caller) => {
      const row = await find(caller);
      await caller.settings.irmaaBrackets.update({
        id: row.id,
        taxYear: 2026,
        filingStatus: "Single",
        brackets: row.brackets.map((b, i) =>
          i === 0
            ? { ...b, magiThreshold: 110_000 }
            : i === 1
              ? { ...b, annualSurcharge: 3000 }
              : b,
        ),
      });
      const after = await find(caller);
      expect(after.origin).toBe("user");
      expect(after.brackets[0]).toEqual({
        ...row.brackets[0],
        magiThreshold: 110_000,
      });
      expect(after.brackets[1]).toEqual({
        magiThreshold: row.brackets[1]!.magiThreshold,
        annualSurcharge: 3000,
      });
    }));
});
