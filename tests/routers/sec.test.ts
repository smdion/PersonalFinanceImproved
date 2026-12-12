/** SEC router: contact handling, status and refresh limits. SEC is mocked. */
import "./setup-mocks";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { randomBytes } from "node:crypto";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { userMessageFor } from "@/lib/budget-api/errors";
import { eq } from "drizzle-orm";
import { encryptStringWithKey } from "@/lib/crypto-envelope";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { getSecContact } from "@/lib/sec/connection";
import { encryptJson } from "@/lib/crypto";

const mocks = vi.hoisted(() => ({ refuse: false, bad: false }));
vi.mock("@/lib/sec/client", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/sec/client")>(
      "@/lib/sec/client",
    );
  return {
    ...actual,
    testSecContact: vi.fn(async () => {
      if (mocks.refuse)
        throw new actual.SecRateLimitError("SEC declined the request (403)");
      if (mocks.bad) {
        const { serviceError } = await import("@/lib/budget-api/errors");
        const e = serviceError("SEC", "SEC: tickers: not JSON", "bad-response");
        e.field = "fields";
        throw e;
      }
      return 1234;
    }),
  };
});
vi.mock("@/server/services/investments/sec-facts", async () => {
  const actual = await vi.importActual<
    typeof import("@/server/services/investments/sec-facts")
  >("@/server/services/investments/sec-facts");
  return {
    ...actual,
    syncSecurityFacts: vi.fn(async () => ({
      checked: 0,
      updated: 0,
      unresolved: 0,
      stoppedBySec: false,
      errors: [],
    })),
  };
});

const KEY = randomBytes(32).toString("base64");
let originalKey: string | undefined;
beforeAll(() => {
  originalKey = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = KEY;
});
afterAll(() => {
  if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = originalKey;
});

import {
  createTestCallerFor,
  createViewerSessionWithPermissions,
  viewerSession,
} from "./setup";
import { secRouter } from "@/server/routers/sec";

const createTestCaller = createTestCallerFor({
  sec: secRouter,
});

describe("sec router", () => {
  let ctx: Awaited<ReturnType<typeof createTestCaller>>;
  beforeAll(async () => {
    ctx = await createTestCaller();
  });
  afterAll(() => ctx.cleanup());

  it("rejects something that isn't an email", async () => {
    await expect(
      ctx.caller.sec.saveContact({ contactEmail: "not-an-email" }),
    ).rejects.toThrow();
  });

  it("doesn't save a contact SEC refuses", async () => {
    mocks.refuse = true;
    await expect(
      ctx.caller.sec.saveContact({ contactEmail: "person@example.com" }),
    ).rejects.toThrow(/declined/);
    expect((await ctx.caller.sec.getStatus()).credentials).toBe("none");
    mocks.refuse = false;
  });

  it("a bad answer from SEC says so, keeps the cause, and saves nothing", async () => {
    mocks.bad = true;
    const error = await ctx.caller.sec
      .saveContact({ contactEmail: "person@example.com" })
      .then(
        () => null,
        (e: unknown) => e,
      );
    const said =
      "SEC sent something Ledgr doesn't understand (fields). Nothing was changed.";
    expect((error as Error).message).toBe(said);
    expect(userMessageFor(error)).toBe(said);
    expect((await ctx.caller.sec.getStatus()).credentials).toBe("none");
    mocks.bad = false;
  });

  it("saves an accepted contact and never returns it", async () => {
    await ctx.caller.sec.saveContact({ contactEmail: "person@example.com" });
    const status = await ctx.caller.sec.getStatus();
    expect(status.credentials).toBe("ok");
    expect(JSON.stringify(status)).not.toContain("person@example.com");
    const stored = ctx.db.select().from(sqliteSchema.apiConnections).all();
    expect(JSON.stringify(stored)).not.toContain("person@example.com"); // encrypted at rest
  });

  it("testConnection words a bad answer as one, not as unreachable", async () => {
    mocks.bad = true;
    expect(await ctx.caller.sec.testConnection()).toEqual({
      ok: false,
      error: "SEC sent something Ledgr doesn't understand (fields).",
    });
    mocks.bad = false;
  });

  it("a saved contact it can't read is named as such, never as not set up", async () => {
    const foreign = encryptStringWithKey(
      randomBytes(32),
      JSON.stringify({ contactEmail: "person@example.com" }),
    );
    const unreadable = [
      foreign,
      { contactEmail: "person@example.com" },
      encryptJson({ contactEmail: "" }),
    ];
    for (const config of unreadable) {
      await ctx.db
        .update(sqliteSchema.apiConnections)
        .set({ config: config as never })
        .where(eq(sqliteSchema.apiConnections.service, "sec"));
      expect(await getSecContact(ctx.rawDb)).toBeNull();
      expect(await ctx.caller.sec.testConnection()).toEqual({
        ok: false,
        error: unreadableCredentialsNote("SEC contact", () => true),
      });
      const status = await ctx.caller.sec.getStatus();
      expect(status.credentials).toBe("unreadable");
      expect(JSON.stringify(status)).not.toContain("person@example.com");
    }
    await ctx.caller.sec.saveContact({ contactEmail: "person@example.com" });
    expect(await getSecContact(ctx.rawDb)).toBe("person@example.com");
  });

  it("limits manual refreshes", async () => {
    await ctx.caller.sec.refreshNow();
    await expect(ctx.caller.sec.refreshNow()).rejects.toThrow(/moments ago/);
  });

  it("needs the sync permission to change anything", async () => {
    for (const session of [
      viewerSession,
      createViewerSessionWithPermissions(["portfolio"]),
    ]) {
      const other = await createTestCaller(session);
      try {
        await expect(
          other.caller.sec.saveContact({ contactEmail: "a@b.co" }),
        ).rejects.toThrow();
        await expect(other.caller.sec.removeConnection()).rejects.toThrow();
      } finally {
        other.cleanup();
      }
    }
  });
});
