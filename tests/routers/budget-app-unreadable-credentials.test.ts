/**
 * A budget app's saved credentials Ledgr can't read (not encrypted, under
 * another ENCRYPTION_KEY, or a field missing) read as not set up, for YNAB
 * and Actual alike: no client is built, and each step names them.
 */
import "./setup-mocks";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestCallerFor } from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { encryptJson } from "@/lib/crypto";
import { BUDGET_API_SERVICE_VALUES } from "@/lib/config/budget-apps";
import {
  budgetApiServiceLabel,
  unreadableCredentialsNote,
} from "@/lib/config/display-labels";
import { syncRouter } from "@/server/routers/sync";

const createTestCaller = createTestCallerFor({ sync: syncRouter });

const UNREADABLE_CONFIGS = [
  ["under another key", { v: 1, iv: "AAAA", ct: "AAAA", tag: "AAAA" }],
  ["unencrypted", { accessToken: "plain", apiKey: "plain" }],
  ["missing a field", encryptJson({ budgetId: "b", budgetSyncId: "s" })],
] as const;

let t: Awaited<ReturnType<typeof createTestCaller>>;
const fetchSpy = vi.fn();
beforeEach(async () => {
  t = await createTestCaller();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchSpy.mockReset();
  t.cleanup();
});

describe.each(BUDGET_API_SERVICE_VALUES)("%s", (service) => {
  const note = unreadableCredentialsNote(service, () => true);

  it.each(UNREADABLE_CONFIGS)("%s: reads as not set up", async (_, config) => {
    expect(note).toContain(
      `saved ${budgetApiServiceLabel(service)} credentials:`,
    );
    await t.db
      .insert(sqliteSchema.apiConnections)
      .values({ service, config: config as never });

    const connection = await t.caller.sync.getConnection();
    expect(connection[service].credentials).toBe("unreadable");
    expect(await t.caller.sync.testConnection({ service })).toEqual({
      ok: false,
      error: note,
    });
    await expect(
      t.caller.sync.setActiveBudgetApi({ value: service }),
    ).rejects.toThrow(note);
    await expect(t.caller.sync.syncAll({ service })).rejects.toThrow(note);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("actual's External URL with unreadable credentials", () => {
  beforeEach(async () => {
    await t.db
      .insert(sqliteSchema.apiConnections)
      .values({ service: "actual", config: { externalUrl: "x" } as never });
    await t.db
      .insert(sqliteSchema.appSettings)
      .values({ key: "active_budget_api", value: "actual" });
  });

  it("is never read, and a change to it is refused, leaving the row", async () => {
    expect((await t.caller.sync.getConnection()).actual.externalUrl).toBeNull();
    expect((await t.caller.sync.getActiveBudgetApiLink()).url).toBeNull();
    await expect(
      t.caller.sync.updateActualExternalUrl({ externalUrl: "https://a.test" }),
    ).rejects.toThrow(unreadableCredentialsNote("actual", () => true));
    const [row] = await t.db
      .select()
      .from(sqliteSchema.apiConnections)
      .where(eq(sqliteSchema.apiConnections.service, "actual"));
    expect(row?.config).toEqual({ externalUrl: "x" });
  });
});
