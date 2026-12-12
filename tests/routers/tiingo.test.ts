/**
 * Tiingo router integration tests — key validation before save, encrypted
 * storage, status never leaking the key, and admin-only key management.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  createViewerSessionWithPermissions,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { serviceError, userMessageFor } from "@/lib/budget-api/errors";
import { tiingoRouter } from "@/server/routers/tiingo";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { getTiingoApiKey } from "@/lib/tiingo/connection";
import { encryptJson } from "@/lib/crypto";

const createTestCaller = createTestCallerFor({
  tiingo: tiingoRouter,
});

const testApiKey = vi.fn();
vi.mock("@/lib/tiingo/client", () => ({
  testApiKey: (key: string) => testApiKey(key),
}));
const refreshMarketCloses = vi.fn(async () => {});
vi.mock("@/server/services/investments/market-close-refresh", () => ({
  refreshMarketCloses: () => refreshMarketCloses(),
}));

describe("tiingo router", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let rawDb: Awaited<ReturnType<typeof createTestCaller>>["rawDb"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    rawDb = ctx.rawDb;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  const storedRow = () =>
    db
      .select()
      .from(sqliteSchema.apiConnections)
      .where(eq(sqliteSchema.apiConnections.service, "tiingo"))
      .get();

  it("reports not connected when no key is stored", async () => {
    expect(await caller.tiingo.getStatus()).toEqual({
      credentials: "none",
      lastSyncedAt: null,
    });
  });

  it("testConnection reports not configured without a stored key", async () => {
    const result = await caller.tiingo.testConnection();
    expect(result.ok).toBe(false);
  });

  it("does not save a key that Tiingo rejects, and says so", async () => {
    testApiKey.mockRejectedValueOnce(
      serviceError("Tiingo", "Authentication failed (403)", "auth", 403),
    );

    await expect(caller.tiingo.saveKey({ apiKey: "bad-key" })).rejects.toThrow(
      "Tiingo didn't accept Ledgr's credentials. An admin can reconnect it in Settings → Integrations. Nothing was changed.",
    );
    expect(storedRow()).toBeUndefined();
  });

  it("does not blame the key when Tiingo is rate-limited", async () => {
    testApiKey.mockRejectedValueOnce(
      serviceError("Tiingo", "Rate limited (429)", "rate-limit", 429),
    );

    const error = await caller.tiingo.saveKey({ apiKey: "good-key" }).then(
      () => null,
      (e: unknown) => e,
    );
    const said =
      "Tiingo asked Ledgr to slow down — try again in a few minutes. Nothing was changed.";
    expect((error as Error).message).toBe(said);
    expect(userMessageFor(error)).toBe(said);
    expect(storedRow()).toBeUndefined();
  });

  it("a bad answer says Tiingo sent something Ledgr doesn't understand", async () => {
    const bad = () => {
      const e = serviceError("Tiingo", "Tiingo: /meta: x", "bad-response");
      e.field = "startDate";
      return e;
    };
    testApiKey.mockRejectedValueOnce(bad());
    await expect(caller.tiingo.saveKey({ apiKey: "good-key" })).rejects.toThrow(
      "Tiingo sent something Ledgr doesn't understand (startDate). Nothing was changed.",
    );
    expect(storedRow()).toBeUndefined();
  });

  it("validates, then stores the key encrypted (never in plaintext)", async () => {
    testApiKey.mockResolvedValueOnce({
      ticker: "SPY",
      startDate: "1993-01-29",
    });

    await caller.tiingo.saveKey({ apiKey: "  good-key-123  " });

    expect(testApiKey).toHaveBeenLastCalledWith("good-key-123");
    const row = storedRow();
    expect(row).toBeDefined();
    expect(JSON.stringify(row!.config)).not.toContain("good-key-123");
    // The held funds are priced at once, only after a saved key.
    expect(refreshMarketCloses).toHaveBeenCalledTimes(1);
  });

  it("getStatus reports connected without returning the key", async () => {
    const status = await caller.tiingo.getStatus();
    expect(status.credentials).toBe("ok");
    expect(JSON.stringify(status)).not.toContain("good-key-123");
  });

  it("testConnection decrypts the stored key and returns the history start", async () => {
    testApiKey.mockResolvedValueOnce({
      ticker: "SPY",
      startDate: "1993-01-29",
    });

    const result = await caller.tiingo.testConnection();

    expect(testApiKey).toHaveBeenLastCalledWith("good-key-123");
    expect(result).toEqual({
      ok: true,
      ticker: "SPY",
      historyStart: "1993-01-29",
    });
  });

  it("testConnection words a bad answer as one, not as unreachable", async () => {
    testApiKey.mockRejectedValueOnce(
      serviceError("Tiingo", "Tiingo: /meta: x", "bad-response"),
    );
    expect(await caller.tiingo.testConnection()).toEqual({
      ok: false,
      error: "Tiingo sent something Ledgr doesn't understand.",
    });
  });

  it("testConnection reports an undecryptable stored key instead of throwing", async () => {
    const row = storedRow()!;
    db.update(sqliteSchema.apiConnections)
      .set({
        // Well-formed envelope that can't be decrypted (wrong key/tag).
        config: { v: 1, iv: "AAAA", ct: "AAAA", tag: "AAAA" } as never,
      })
      .where(eq(sqliteSchema.apiConnections.id, row.id))
      .run();

    const calls = testApiKey.mock.calls.length;
    const result = await caller.tiingo.testConnection();

    expect(result).toEqual({
      ok: false,
      error: unreadableCredentialsNote("Tiingo key", () => true),
    });
    expect(testApiKey.mock.calls.length).toBe(calls);
  });

  it("a key it can't read, stored unencrypted or empty, reads as no key, never as plaintext", async () => {
    for (const config of [
      { v: 1, iv: "AAAA", ct: "AAAA", tag: "AAAA" },
      { apiKey: "plain-made-up-key" },
      encryptJson({ apiKey: "" }),
    ]) {
      await db
        .update(sqliteSchema.apiConnections)
        .set({ config: config as never })
        .where(eq(sqliteSchema.apiConnections.service, "tiingo"));
      expect(await getTiingoApiKey(rawDb)).toBeNull();
      expect(await caller.tiingo.testConnection()).toEqual({
        ok: false,
        error: unreadableCredentialsNote("Tiingo key", () => true),
      });
      const status = await caller.tiingo.getStatus();
      expect(status.credentials).toBe("unreadable");
      expect(testApiKey).not.toHaveBeenCalledWith("plain-made-up-key");
    }
  });

  it("removeConnection deletes the stored key", async () => {
    await caller.tiingo.removeConnection();
    expect(storedRow()).toBeUndefined();
    expect((await caller.tiingo.getStatus()).credentials).toBe("none");
  });

  describe("admin-only", () => {
    it("rejects saveKey from a viewer with sync permission", async () => {
      const session = createViewerSessionWithPermissions(["sync"]);
      const { caller: viewer, cleanup: done } = await createTestCaller(session);
      try {
        await expect(viewer.tiingo.saveKey({ apiKey: "x" })).rejects.toThrow();
      } finally {
        done();
      }
    });

    it("rejects testConnection from a viewer with sync permission", async () => {
      const session = createViewerSessionWithPermissions(["sync"]);
      const { caller: viewer, cleanup: done } = await createTestCaller(session);
      try {
        await expect(viewer.tiingo.testConnection()).rejects.toMatchObject({
          code: "FORBIDDEN",
        });
      } finally {
        done();
      }
    });
  });
});
