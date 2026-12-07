/**
 * Tax limits router tests — CRUD for contributionLimits, taxBrackets,
 * ltcgBrackets, irmaaBrackets, and fplByHousehold.
 *
 * Each test uses its own createTestCaller() to get a fresh isolated DB,
 * avoiding conflicts with pre-seeded migration data.
 */
import "./setup-mocks";
import { vi, describe, it, expect } from "vitest";
import { createTestCallerFor, adminSession } from "./setup";
import { readTaxData } from "../helpers/tax-data";
import { and, eq } from "drizzle-orm";
import {
  applyReferenceData,
  reconcileTaxDataFiles,
} from "@/lib/db/migrate/reference-data";
import * as schema from "@/lib/db/schema-sqlite";
import { settingsRouter } from "@/server/routers/settings";

const createTestCaller = createTestCallerFor({
  settings: settingsRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

// ─────────────────────────────────────────────────────────────────────────────
// CONTRIBUTION LIMITS
// ─────────────────────────────────────────────────────────────────────────────

describe("settings.contributionLimits", () => {
  it("list returns the seeded reference rows", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const rows = await caller.settings.contributionLimits.list();
      // The test DB carries tax-data/us-federal/ (every shipped year).
      expect(rows.some((r) => r.taxYear === 2026)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("create inserts a contribution limit and returns it", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "ira_limit",
        value: "23500",
      });
      expect(result).toBeDefined();
      expect(result!.taxYear).toBe(2099);
      expect(result!.limitType).toBe("ira_limit");
      expect(result!.value).toBe("23500");
    } finally {
      cleanup();
    }
  });

  it("created limit appears in list", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.contributionLimits.create({
        taxYear: 2098,
        limitType: "ira_limit",
        value: "5000",
      });
      const rows = await caller.settings.contributionLimits.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeDefined();
      expect(found!.value).toBe("5000");
    } finally {
      cleanup();
    }
  });

  it("create with notes stores them", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "ira_catchup_limit",
        value: "7000",
        notes: "Standard IRA limit",
      });
      expect(result!.notes).toBe("Standard IRA limit");
    } finally {
      cleanup();
    }
  });

  it("update changes the value", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "hsa_individual_limit",
        value: "8300",
      });
      const updated = await caller.settings.contributionLimits.update({
        id: created!.id,
        taxYear: 2099,
        limitType: "hsa_individual_limit",
        value: "8550",
      });
      expect(updated!.value).toBe("8550");
    } finally {
      cleanup();
    }
  });

  it("delete removes the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "401k_catchup_limit",
        value: "999",
      });
      await caller.settings.contributionLimits.delete({ id: created!.id });
      const rows = await caller.settings.contributionLimits.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("refuses a key Ledgr doesn't know, on create and on update", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.contributionLimits.create({
          taxYear: 2099,
          limitType: "household_own_cap",
          value: "1000",
        }),
      ).rejects.toThrow(/Not a limit Ledgr knows/);
      const row = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "ira_limit",
        value: "7000",
      });
      await expect(
        caller.settings.contributionLimits.update({
          id: row!.id,
          taxYear: 2099,
          limitType: "roth_ira_magi_limit_mfj",
          value: "7000",
        }),
      ).rejects.toThrow(/Not a limit Ledgr knows/);
    } finally {
      cleanup();
    }
  });

  it("rejects invalid taxYear below 2000", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.contributionLimits.create({
          taxYear: 1999,
          limitType: "ira_limit",
          value: "100",
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });

  it("refuses a value its column can't hold, on both databases, and keeps the largest it can", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      // value is numeric(14,6): eight digits before the point.
      const largest = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "ira_limit",
        value: "99999999.999999",
      });
      expect(largest!.value).toBe("99999999.999999");
      for (const value of ["100000000", "-100000000", "1e9"])
        await expect(
          caller.settings.contributionLimits.create({
            taxYear: 2099,
            limitType: "hsa_individual_limit",
            value,
          }),
        ).rejects.toThrow(/at most 8 digits before the decimal point/);
      await expect(
        caller.settings.contributionLimits.update({
          id: largest!.id,
          taxYear: 2099,
          limitType: "ira_limit",
          value: "100000000",
        }),
      ).rejects.toThrow(/at most 8 digits before the decimal point/);
    } finally {
      cleanup();
    }
  });

  it("rejects non-numeric value string", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.contributionLimits.create({
          taxYear: 2099,
          limitType: "ira_limit",
          value: "abc",
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TAX BRACKETS
// ─────────────────────────────────────────────────────────────────────────────

const SAMPLE_BRACKETS = [
  { threshold: 0, baseWithholding: 0, rate: 0.1 },
  { threshold: 23200, baseWithholding: 2320, rate: 0.12 },
  { threshold: 94300, baseWithholding: 10852, rate: 0.22 },
];

describe("settings.taxBrackets", () => {
  it("list returns the seeded reference rows", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const rows = await caller.settings.taxBrackets.list();
      // The test DB carries tax-data/us-federal/ (every shipped year).
      expect(rows.some((r) => r.taxYear === 2026)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("create inserts brackets and returns the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      // Use a year unlikely to conflict with seed data
      const result = await caller.settings.taxBrackets.create({
        taxYear: 2099,
        filingStatus: "MFJ",
        w4Checkbox: false,
        brackets: SAMPLE_BRACKETS,
      });
      expect(result).toBeDefined();
      expect(result!.taxYear).toBe(2099);
      expect(result!.filingStatus).toBe("MFJ");
    } finally {
      cleanup();
    }
  });

  it("update changes the brackets data", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.taxBrackets.create({
        taxYear: 2098,
        filingStatus: "HOH",
        w4Checkbox: true,
        brackets: SAMPLE_BRACKETS,
      });
      const newBrackets = [
        { threshold: 0, baseWithholding: 0, rate: 0.1 },
        { threshold: 50000, baseWithholding: 5000, rate: 0.22 },
      ];
      const updated = await caller.settings.taxBrackets.update({
        id: created!.id,
        taxYear: 2098,
        filingStatus: "HOH",
        w4Checkbox: true,
        brackets: newBrackets,
      });
      expect(updated).toBeDefined();
    } finally {
      cleanup();
    }
  });

  it.each([
    ["rate", { threshold: 0, baseWithholding: 0, rate: -0.1 }],
    ["threshold", { threshold: -1, baseWithholding: 0, rate: 0.1 }],
    ["base withholding", { threshold: 0, baseWithholding: -5, rate: 0.1 }],
  ])(
    "refuses a row whose %s is below 0, and saves nothing",
    async (field, row) => {
      const { caller, cleanup } = await createTestCaller(adminSession);
      try {
        const before = await caller.settings.taxBrackets.list();
        await expect(
          caller.settings.taxBrackets.create({
            taxYear: 2096,
            filingStatus: "Single",
            w4Checkbox: false,
            brackets: [row],
          }),
        ).rejects.toThrow(`A withholding table's ${field} can't be below 0.`);
        expect(await caller.settings.taxBrackets.list()).toEqual(before);
      } finally {
        cleanup();
      }
    },
  );

  it("saves a table whose rows don't continue, with a warning naming the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const brackets = [
        { threshold: 0, baseWithholding: 0, rate: 0.1 },
        { threshold: 50000, baseWithholding: 4000, rate: 0.22 },
      ];
      const created = await caller.settings.taxBrackets.create({
        taxYear: 2095,
        filingStatus: "MFJ",
        w4Checkbox: false,
        brackets,
      });
      expect(created?.brackets).toEqual(brackets);
      expect(created?.warning).toMatch(
        /^The Married filing jointly table doesn't continue at \$50,000\.00/,
      );
      const fixed = await caller.settings.taxBrackets.update({
        id: created!.id,
        taxYear: 2095,
        filingStatus: "MFJ",
        w4Checkbox: false,
        brackets: [brackets[0]!, { ...brackets[1]!, baseWithholding: 5000 }],
      });
      expect(fixed?.warning).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("delete removes the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.taxBrackets.create({
        taxYear: 2097,
        filingStatus: "Single",
        w4Checkbox: false,
        brackets: SAMPLE_BRACKETS,
      });
      await caller.settings.taxBrackets.delete({ id: created!.id });
      const rows = await caller.settings.taxBrackets.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("rejects invalid filing status", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.taxBrackets.create({
          taxYear: 2099,
          // @ts-expect-error — testing invalid input
          filingStatus: "InvalidStatus",
          w4Checkbox: false,
          brackets: SAMPLE_BRACKETS,
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LTCG BRACKETS
// ─────────────────────────────────────────────────────────────────────────────

const SAMPLE_LTCG = [
  { threshold: 0, rate: 0 },
  { threshold: 94050, rate: 0.15 },
  { threshold: null, rate: 0.2 },
];

describe("settings.ltcgBrackets", () => {
  it("list returns the seeded reference rows", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const rows = await caller.settings.ltcgBrackets.list();
      // The test DB carries tax-data/us-federal/ (every shipped year).
      expect(rows.some((r) => r.taxYear === 2026)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("create inserts LTCG brackets", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.settings.ltcgBrackets.create({
        taxYear: 2099,
        filingStatus: "MFJ",
        brackets: SAMPLE_LTCG,
      });
      expect(result).toBeDefined();
      expect(result!.taxYear).toBe(2099);
    } finally {
      cleanup();
    }
  });

  it("update changes LTCG brackets", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.ltcgBrackets.create({
        taxYear: 2098,
        filingStatus: "Single",
        brackets: [
          { threshold: 0, rate: 0 },
          { threshold: null, rate: 0.15 },
        ],
      });
      const updated = await caller.settings.ltcgBrackets.update({
        id: created!.id,
        taxYear: 2098,
        filingStatus: "Single",
        brackets: [
          { threshold: 0, rate: 0 },
          { threshold: 50000, rate: 0.15 },
          { threshold: null, rate: 0.2 },
        ],
      });
      expect(updated).toBeDefined();
    } finally {
      cleanup();
    }
  });

  it("delete removes the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.ltcgBrackets.create({
        taxYear: 2097,
        filingStatus: "HOH",
        brackets: SAMPLE_LTCG,
      });
      await caller.settings.ltcgBrackets.delete({ id: created!.id });
      const rows = await caller.settings.ltcgBrackets.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeUndefined();
    } finally {
      cleanup();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// IRMAA BRACKETS
// ─────────────────────────────────────────────────────────────────────────────

const SAMPLE_IRMAA = [
  { magiThreshold: 0, annualSurcharge: 0 },
  { magiThreshold: 206000, annualSurcharge: 2092 },
  { magiThreshold: 258000, annualSurcharge: 5232 },
];

describe("settings.irmaaBrackets", () => {
  it("list returns the seeded reference rows", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const rows = await caller.settings.irmaaBrackets.list();
      // The test DB carries tax-data/us-federal/ (every shipped year).
      expect(rows.some((r) => r.taxYear === 2026)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("create inserts IRMAA brackets", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.settings.irmaaBrackets.create({
        taxYear: 2099,
        filingStatus: "MFJ",
        brackets: SAMPLE_IRMAA,
      });
      expect(result).toBeDefined();
      expect(result!.taxYear).toBe(2099);
    } finally {
      cleanup();
    }
  });

  it("update changes IRMAA brackets", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.irmaaBrackets.create({
        taxYear: 2098,
        filingStatus: "Single",
        brackets: SAMPLE_IRMAA,
      });
      const updated = await caller.settings.irmaaBrackets.update({
        id: created!.id,
        taxYear: 2098,
        filingStatus: "Single",
        brackets: [
          { magiThreshold: 0, annualSurcharge: 0 },
          { magiThreshold: 103000, annualSurcharge: 1046 },
        ],
      });
      expect(updated).toBeDefined();
    } finally {
      cleanup();
    }
  });

  it("delete removes the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.irmaaBrackets.create({
        taxYear: 2097,
        filingStatus: "HOH",
        brackets: SAMPLE_IRMAA,
      });
      await caller.settings.irmaaBrackets.delete({ id: created!.id });
      const rows = await caller.settings.irmaaBrackets.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("rejects invalid filing status", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.irmaaBrackets.create({
          taxYear: 2099,
          // @ts-expect-error — testing invalid input
          filingStatus: "BadStatus",
          brackets: SAMPLE_IRMAA,
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FPL BY HOUSEHOLD
// ─────────────────────────────────────────────────────────────────────────────

const SAMPLE_FPL = {
  "1": 15650,
  "2": 21150,
  "3": 26650,
  "4": 32150,
  "5": 37650,
  "6": 43150,
  "7": 48650,
  "8": 54150,
};

describe("settings.fplByHousehold", () => {
  it("list returns the seeded reference rows", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const rows = await caller.settings.fplByHousehold.list();
      // The test DB carries tax-data/us-federal/ (every shipped year).
      expect(rows.some((r) => r.taxYear === 2026)).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("create inserts an FPL row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.settings.fplByHousehold.create({
        taxYear: 2099,
        amounts: SAMPLE_FPL,
      });
      expect(result).toBeDefined();
      expect(result!.taxYear).toBe(2099);
      expect((result!.amounts as Record<string, number>)["4"]).toBe(32150);
    } finally {
      cleanup();
    }
  });

  it("update changes FPL amounts", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.fplByHousehold.create({
        taxYear: 2098,
        amounts: SAMPLE_FPL,
      });
      const updated = await caller.settings.fplByHousehold.update({
        id: created!.id,
        taxYear: 2098,
        amounts: { ...SAMPLE_FPL, "1": 16000 },
      });
      expect((updated!.amounts as Record<string, number>)["1"]).toBe(16000);
    } finally {
      cleanup();
    }
  });

  it("delete removes the row", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const created = await caller.settings.fplByHousehold.create({
        taxYear: 2097,
        amounts: SAMPLE_FPL,
      });
      await caller.settings.fplByHousehold.delete({ id: created!.id });
      const rows = await caller.settings.fplByHousehold.list();
      const found = rows.find((r: { id: number }) => r.id === created!.id);
      expect(found).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("rejects a partial amounts map (missing household sizes)", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.settings.fplByHousehold.create({
          taxYear: 2099,
          // @ts-expect-error — testing invalid input (missing sizes 5-8)
          amounts: { "1": 15650, "2": 21150, "3": 26650, "4": 32150 },
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });
});

// Where a figure came from: an edit makes it the household's only when the
// value changes; a shipped figure is reset, never deleted.
describe("settings.contributionLimits — provenance", () => {
  const ira2026 = async (
    caller: Awaited<ReturnType<typeof createTestCaller>>["caller"],
  ) =>
    (await caller.settings.contributionLimits.list()).find(
      (r) => r.taxYear === 2026 && r.limitType === "ira_limit",
    )!;

  it("saving a shipped figure unchanged keeps it shipped (just confirmed)", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const row = await ira2026(caller);
      expect(row.origin).toBe("seed");
      await caller.settings.contributionLimits.update({
        id: row.id,
        taxYear: 2026,
        limitType: "ira_limit",
        value: "7500.00",
        notes: row.notes,
      });
      const after = await ira2026(caller);
      expect(after.origin).toBe("seed");
      expect(after.confirmedAt).not.toBeNull();
    } finally {
      cleanup();
    }
  });

  it("changing it makes it the household's; Reset to shipped puts the shipped value back", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const row = await ira2026(caller);
      await caller.settings.contributionLimits.update({
        id: row.id,
        taxYear: 2026,
        limitType: "ira_limit",
        value: "9000",
        notes: row.notes,
      });
      expect(await ira2026(caller)).toMatchObject({ origin: "user" });
      await caller.settings.contributionLimits.resetToShipped({ id: row.id });
      const reset = await ira2026(caller);
      expect(reset.origin).toBe("seed");
      expect(Number(reset.value)).toBe(7500);
    } finally {
      cleanup();
    }
  });

  it("after an approved community update: it's what Ledgr ships, Reset returns to it, and a restore re-applies it", async () => {
    const { caller, db, rawDb, cleanup } = await createTestCaller(adminSession);
    try {
      const update = readTaxData();
      update.dataVersion += 1;
      update.years["2026"]!.limits.ira_limit!.value = 7600;
      db.insert(schema.taxDataUpdates)
        .values({
          dataVersion: update.dataVersion,
          fileText: JSON.stringify(update),
          signature: "[]",
          status: "applied",
        })
        .run();
      await applyReferenceData(rawDb);
      expect(await ira2026(caller)).toMatchObject({ origin: "community" });
      const listed = (await caller.settings.contributionLimits.list()).find(
        (r) => r.taxYear === 2026 && r.limitType === "ira_limit",
      )!;
      expect(listed.shippedValue).toBe(7600);

      const row = await ira2026(caller);
      await caller.settings.contributionLimits.update({
        id: row.id,
        taxYear: 2026,
        limitType: "ira_limit",
        value: "9000",
        notes: row.notes,
      });
      await caller.settings.contributionLimits.resetToShipped({ id: row.id });
      expect(Number((await ira2026(caller)).value)).toBe(7600);

      // A restore that brings back the old shipped value: re-applied.
      db.update(schema.contributionLimits)
        .set({ value: "7500", origin: "seed", sourceVersion: 0 })
        .where(
          and(
            eq(schema.contributionLimits.taxYear, 2026),
            eq(schema.contributionLimits.limitType, "ira_limit"),
          ),
        )
        .run();
      await applyReferenceData(rawDb);
      expect(Number((await ira2026(caller)).value)).toBe(7600);
    } finally {
      cleanup();
    }
  });

  it("applying the tax data is one transaction: a failure in the update undoes the shipped pass", async () => {
    const { caller, db, rawDb, cleanup } = await createTestCaller(adminSession);
    try {
      const row = await ira2026(caller);
      db.update(schema.contributionLimits)
        .set({ value: "7000", origin: "seed", sourceVersion: 0 })
        .where(eq(schema.contributionLimits.id, row.id))
        .run();
      const bad = readTaxData();
      bad.formatVersion = 99; // the community pass throws before writing
      await expect(
        reconcileTaxDataFiles(rawDb, [
          { file: readTaxData(), mode: "seed" },
          { file: bad, mode: "community" },
        ]),
      ).rejects.toThrow(/format 99/);
      // The shipped pass's correction (7000 → 7500) was rolled back.
      expect(Number((await ira2026(caller)).value)).toBe(7000);
    } finally {
      cleanup();
    }
  });

  it("a shipped figure can't be deleted; one Ledgr doesn't ship can", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const row = await ira2026(caller);
      await expect(
        caller.settings.contributionLimits.delete({ id: row.id }),
      ).rejects.toThrow(/Reset to shipped/);
      const own = await caller.settings.contributionLimits.create({
        taxYear: 2099,
        limitType: "ira_limit",
        value: "7000",
      });
      await caller.settings.contributionLimits.delete({ id: own!.id });
    } finally {
      cleanup();
    }
  });

  it("a +Year copy is carried forward, not the household's own", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const row = await caller.settings.contributionLimits.create({
        taxYear: 2031,
        limitType: "ira_limit",
        value: "7500",
        carried: true,
      });
      expect(row).toMatchObject({ origin: "carried", confirmedAt: null });
    } finally {
      cleanup();
    }
  });
});

describe("settings.taxData", () => {
  it("Add year copies every table forward as carried, listed to confirm", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      // Copied from the newest shipped year.
      const file = readTaxData();
      const newest = Math.max(...Object.keys(file.years).map(Number));
      const { copied } = await caller.settings.taxData.addYear({ year: 2031 });
      expect(copied).toEqual({
        contribution_limits: newest,
        tax_brackets: newest,
        ltcg_brackets: newest,
        irmaa_brackets: newest,
        fpl_by_household: newest,
      });
      const ira = (await caller.settings.contributionLimits.list()).find(
        (r) => r.taxYear === 2031 && r.limitType === "ira_limit",
      )!;
      expect(ira).toMatchObject({ origin: "carried", confirmedAt: null });
      expect(Number(ira.value)).toBe(
        file.years[String(newest)]!.limits.ira_limit!.value,
      );

      const status = await caller.settings.taxData.getStatus();
      expect(status.carriedRows.length).toBeGreaterThan(30);
      expect(status.needsAttention).toBe(true);
      // Running it again changes nothing (every table has the year).
      expect(
        (await caller.settings.taxData.addYear({ year: 2031 })).copied,
      ).toEqual({});

      // Confirming takes a figure off the list; it stays carried.
      await caller.settings.taxData.confirm({
        table: "contribution_limits",
        id: ira.id,
      });
      const after = await caller.settings.taxData.getStatus();
      expect(after.carriedRows.length).toBe(status.carriedRows.length - 1);
      expect(
        (await caller.settings.contributionLimits.list()).find(
          (r) => r.id === ira.id,
        ),
      ).toMatchObject({ origin: "carried" });
    } finally {
      cleanup();
    }
  });

  it("each IRS limit carries the value Ledgr ships", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const ira = (await caller.settings.contributionLimits.list()).find(
        (r) => r.taxYear === 2026 && r.limitType === "ira_limit",
      )!;
      expect(ira.shippedValue).toBe(7500);
    } finally {
      cleanup();
    }
  });
});
