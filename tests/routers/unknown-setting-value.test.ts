/** A closed-set setting holding a value this version doesn't know (a newer
 *  Ledgr's backup, restored) is listed as unset, so every page reads its
 *  default instead of sending the value on to a query that refuses it. The
 *  stored value stays, and the read logs it once. Invented values only. */
import "./setup-mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import {
  SK_DATA_BROWSER_TABLE,
  SK_SIMULATION_PRESET,
} from "@/lib/constants/settings-keys";
import { adminSession, createTestCallerFor } from "./setup";
import { settingsRouter } from "@/server/routers/settings";
import { versionRouter } from "@/server/routers/version";

const createTestCaller = createTestCallerFor({
  settings: settingsRouter,
  version: versionRouter,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

const NEWER_PRESET = "a-newer-ledgr-preset";

afterEach(() => vi.restoreAllMocks());

function storePreset(db: Ctx["db"], value: string) {
  db.insert(schema.appSettings)
    .values({ key: SK_SIMULATION_PRESET, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value } })
    .run();
}

function storedPreset(db: Ctx["db"]): unknown {
  return db
    .select({ value: schema.appSettings.value })
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, SK_SIMULATION_PRESET))
    .get()?.value;
}

async function listedPreset(caller: Ctx["caller"]) {
  const rows = await caller.settings.appSettings.list();
  return rows.find((r) => r.key === SK_SIMULATION_PRESET)?.value;
}

describe("a closed-set setting with a value this version doesn't know", () => {
  it("lists a known preset as stored", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      storePreset(db, "conservative");
      expect(await listedPreset(caller)).toBe("conservative");
    } finally {
      cleanup();
    }
  });

  it("lists an unknown preset as unset, stored and logged", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      storePreset(db, NEWER_PRESET);
      expect(await listedPreset(caller)).toBeUndefined();
      expect(storedPreset(db)).toBe(NEWER_PRESET);
      const events = logged.mock.calls.map((c) => String(c[0]));
      expect(events.some((e) => e.includes(SK_SIMULATION_PRESET))).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("a restore brings it back as stored, and it lists as unset", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      storePreset(db, NEWER_PRESET);
      const version = await caller.version.create({ name: "newer preset" });
      storePreset(db, "conservative");
      await caller.version.restore({ id: version.id });
      expect(storedPreset(db)).toBe(NEWER_PRESET);
      expect(await listedPreset(caller)).toBeUndefined();
    } finally {
      cleanup();
    }
  });
});

describe("the Data Browser's table, a closed set of the tables it lists", () => {
  async function listedTable(caller: Ctx["caller"]) {
    const rows = await caller.settings.appSettings.list();
    return rows.find((r) => r.key === SK_DATA_BROWSER_TABLE)?.value;
  }

  it("lists a table it lists as stored, and a newer Ledgr's table as unset", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      await caller.settings.appSettings.upsert({
        key: SK_DATA_BROWSER_TABLE,
        value: "people",
      });
      expect(await listedTable(caller)).toBe("people");
      db.update(schema.appSettings)
        .set({ value: "a_newer_ledgr_table" })
        .where(eq(schema.appSettings.key, SK_DATA_BROWSER_TABLE))
        .run();
      expect(await listedTable(caller)).toBeUndefined();
      await expect(
        caller.settings.appSettings.upsert({
          key: SK_DATA_BROWSER_TABLE,
          value: "a_newer_ledgr_table",
        }),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });
});
