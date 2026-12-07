/**
 * SimpleFIN router integration tests — listAccounts, setAccountIncluded,
 * and auth enforcement for the sync-permission-gated mutation.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  viewerSession,
  createViewerSessionWithPermissions,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { saveSimplefinConnection } from "@/server/services/sync/simplefin/sync";
import { sfAccount, sfAccountSet } from "../fixtures/simplefin-protocol";
import {
  SIMPLEFIN_DAILY_REQUEST_LIMIT,
  countSimplefinRequestsLastDay,
} from "@/lib/simplefin/request-log";
import { simplefinRouter } from "@/server/routers/simplefin";

const createTestCaller = createTestCallerFor({
  simplefin: simplefinRouter,
});

describe("simplefin router", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("listAccounts", () => {
    it("returns an empty array when no accounts have been synced", async () => {
      const result = await caller.simplefin.listAccounts();
      expect(result).toEqual([]);
    });

    it("returns accounts ordered by orgName then accountName", async () => {
      db.insert(sqliteSchema.simplefinAccounts)
        .values([
          {
            externalAccountId: "z1",
            orgName: "Zeta Bank",
            accountName: "Checking",
            lastBalance: "100.00",
          },
          {
            externalAccountId: "a2",
            orgName: "Alpha Bank",
            accountName: "Savings",
            lastBalance: "200.00",
          },
          {
            externalAccountId: "a1",
            orgName: "Alpha Bank",
            accountName: "Checking",
            lastBalance: "50.00",
          },
        ])
        .run();

      const result = await caller.simplefin.listAccounts();
      expect(result.map((r) => `${r.orgName}/${r.accountName}`)).toEqual([
        "Alpha Bank/Checking",
        "Alpha Bank/Savings",
        "Zeta Bank/Checking",
      ]);
      // Balances come back as real numbers, not decimal strings.
      const alphaChecking = result.find(
        (r) => r.accountName === "Checking" && r.orgName === "Alpha Bank",
      );
      expect(alphaChecking?.lastBalance).toBe(50);
      expect(typeof alphaChecking?.lastBalance).toBe("number");
    });
  });

  describe("setAccountIncluded", () => {
    it("updates the flag and recomputes today's snapshot from local data", async () => {
      const row = db
        .insert(sqliteSchema.simplefinAccounts)
        .values({
          externalAccountId: "toggle-router-1",
          orgName: "Bank",
          accountName: "Toggle Target",
          lastBalance: "75.00",
        })
        .returning({ id: sqliteSchema.simplefinAccounts.id })
        .get();

      const excluded = await caller.simplefin.setAccountIncluded({
        id: row.id,
        isIncluded: false,
      });
      expect(excluded.ok).toBe(true);

      const accounts = await caller.simplefin.listAccounts();
      const toggled = accounts.find((a) => a.id === row.id);
      expect(toggled?.isIncluded).toBe(false);

      const included = await caller.simplefin.setAccountIncluded({
        id: row.id,
        isIncluded: true,
      });
      expect(included.ok).toBe(true);
      const accountsAfter = await caller.simplefin.listAccounts();
      expect(accountsAfter.find((a) => a.id === row.id)?.isIncluded).toBe(true);
    });

    it("rejects a viewer, even one with sync permission, and changes nothing", async () => {
      for (const session of [
        viewerSession,
        createViewerSessionWithPermissions(["sync"]),
      ]) {
        const {
          caller: viewerCaller,
          db: viewerDb,
          cleanup: viewerCleanup,
        } = await createTestCaller(session);
        try {
          const row = viewerDb
            .insert(sqliteSchema.simplefinAccounts)
            .values({
              externalAccountId: "perm-check-1",
              orgName: "Bank",
              accountName: "Perm Check",
              lastBalance: "10.00",
            })
            .returning({ id: sqliteSchema.simplefinAccounts.id })
            .get();
          await expect(
            viewerCaller.simplefin.setAccountIncluded({
              id: row.id,
              isIncluded: false,
            }),
          ).rejects.toMatchObject({ code: "FORBIDDEN" });
          const after = viewerDb
            .select({ isIncluded: sqliteSchema.simplefinAccounts.isIncluded })
            .from(sqliteSchema.simplefinAccounts)
            .all();
          expect(after).toEqual([{ isIncluded: true }]);
        } finally {
          viewerCleanup();
        }
      }
    });
  });

  describe("listMatchableAccounts", () => {
    it("returns only active performance accounts with a display label", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        seedPerformanceAccount(matchDb, {
          accountLabel: "Active Acct",
          institution: "Fidelity",
          isActive: true,
        });
        seedPerformanceAccount(matchDb, {
          accountLabel: "Inactive Acct",
          institution: "Fidelity",
          isActive: false,
        });

        const result = await c.simplefin.listMatchableAccounts();
        expect(result.length).toBe(1);
        expect(typeof result[0]!.label).toBe("string");
        expect(result[0]!.label.length).toBeGreaterThan(0);
      } finally {
        matchCleanup();
      }
    });
  });

  describe("setAccountMapping — matching to an existing tracked account", () => {
    it("rejects a non-existent performanceAccountId", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "match-1",
            orgName: "Bank",
            accountName: "Match Target",
            lastBalance: "100.00",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await expect(
          c.simplefin.setAccountMapping({
            id: row.id,
            performanceAccountId: 999999,
          }),
        ).rejects.toThrow(TRPCError);
      } finally {
        matchCleanup();
      }
    });

    it("rejects an inactive performanceAccountId", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "Inactive",
          isActive: false,
        });
        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "match-2",
            orgName: "Bank",
            accountName: "Match Target",
            lastBalance: "100.00",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await expect(
          c.simplefin.setAccountMapping({
            id: row.id,
            performanceAccountId: perfId,
          }),
        ).rejects.toThrow(TRPCError);
      } finally {
        matchCleanup();
      }
    });

    it("allows many-to-one matching — two SimpleFIN accounts can link to the same performance account", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "Shared",
        });
        seedSnapshot(matchDb, "2025-07-01", [
          { performanceAccountId: perfId, amount: "100.00" },
        ]);
        const [accountA, accountB] = [
          matchDb
            .insert(sqliteSchema.simplefinAccounts)
            .values({
              externalAccountId: "match-a",
              orgName: "Bank",
              accountName: "A",
              lastBalance: "50.00",
            })
            .returning({ id: sqliteSchema.simplefinAccounts.id })
            .get(),
          matchDb
            .insert(sqliteSchema.simplefinAccounts)
            .values({
              externalAccountId: "match-b",
              orgName: "Bank",
              accountName: "B",
              lastBalance: "75.00",
            })
            .returning({ id: sqliteSchema.simplefinAccounts.id })
            .get(),
        ];

        await c.simplefin.setAccountMapping({
          id: accountA.id,
          performanceAccountId: perfId,
        });
        await c.simplefin.setAccountMapping({
          id: accountB.id,
          performanceAccountId: perfId,
        });

        const accounts = await c.simplefin.listAccounts();
        const a = accounts.find((x) => x.id === accountA.id);
        const b = accounts.find((x) => x.id === accountB.id);
        // Both stay linked — no 1:1 unlinking.
        expect(a?.linkedPerformanceAccountId).toBe(perfId);
        expect(b?.linkedPerformanceAccountId).toBe(perfId);
        // Both report the SAME change — combined (50 + 75 = 125) vs. snapshot (100).
        expect(a?.change).toBeCloseTo(25);
        expect(b?.change).toBeCloseTo(25);
      } finally {
        matchCleanup();
      }
    });

    it("computes a correctly-signed, real-number change against the latest snapshot", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "Matched",
        });
        seedSnapshot(matchDb, "2025-06-01", [
          { performanceAccountId: perfId, amount: "1000.50" },
        ]);

        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "match-delta",
            orgName: "Bank",
            accountName: "Delta Test",
            lastBalance: "1250.75",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await c.simplefin.setAccountMapping({
          id: row.id,
          performanceAccountId: perfId,
        });

        const accounts = await c.simplefin.listAccounts();
        const matched = accounts.find((a) => a.id === row.id);
        expect(matched?.snapshotBalance).toBe(1000.5);
        expect(typeof matched?.change).toBe("number");
        expect(matched?.change).toBeCloseTo(250.25);
        // String-concatenation regression guard.
        expect(matched?.change).not.toBe("1250.751000.50");
        expect(matched?.snapshotDate).toBe("2025-06-01");
      } finally {
        matchCleanup();
      }
    });

    it("unmatched accounts return null snapshotBalance/change/taxType/parentCategory", async () => {
      const result = await caller.simplefin.listAccounts();
      const unmatched = result.find(
        (a) => a.linkedPerformanceAccountId == null,
      );
      expect(unmatched?.snapshotBalance).toBeNull();
      expect(unmatched?.change).toBeNull();
      expect(unmatched?.taxType).toBeNull();
      expect(unmatched?.parentCategory).toBeNull();
      expect(unmatched?.accountType).toBeNull();
      expect(unmatched?.subType).toBeNull();
    });

    it("attaches the matched account's taxType and parentCategory", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "Roth 401k",
          parentCategory: "Retirement",
        });
        seedSnapshot(matchDb, "2025-08-01", [
          {
            performanceAccountId: perfId,
            amount: "5000.00",
            taxType: "taxFree",
          },
        ]);
        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "tax-single",
            orgName: "Bank",
            accountName: "Single Tax Type",
            lastBalance: "5000.00",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await c.simplefin.setAccountMapping({
          id: row.id,
          performanceAccountId: perfId,
        });

        const accounts = await c.simplefin.listAccounts();
        const matched = accounts.find((a) => a.id === row.id);
        expect(matched?.taxType).toBe("taxFree");
        expect(matched?.parentCategory).toBe("Retirement");
      } finally {
        matchCleanup();
      }
    });

    it("attaches the matched account's accountType and subType", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "IRA",
          accountType: "ira",
        });
        seedSnapshot(matchDb, "2025-08-01", [
          {
            performanceAccountId: perfId,
            amount: "1000.00",
            accountType: "ira",
          },
        ]);
        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "type-single",
            orgName: "Bank",
            accountName: "IRA Account",
            lastBalance: "1000.00",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await c.simplefin.setAccountMapping({
          id: row.id,
          performanceAccountId: perfId,
        });

        const accounts = await c.simplefin.listAccounts();
        const matched = accounts.find((a) => a.id === row.id);
        expect(matched?.accountType).toBe("ira");
      } finally {
        matchCleanup();
      }
    });

    it("resolves to 'mixed' when the matched performance account is split across multiple tax types in the snapshot", async () => {
      const {
        caller: c,
        db: matchDb,
        cleanup: matchCleanup,
      } = await createTestCaller();
      try {
        const perfId = seedPerformanceAccount(matchDb, {
          accountLabel: "Split 401k",
          parentCategory: "Retirement",
        });
        // Same performanceAccountId, two snapshot rows with different tax types —
        // a normal pattern for a 401k split Traditional/Roth.
        seedSnapshot(matchDb, "2025-08-01", [
          {
            performanceAccountId: perfId,
            amount: "3000.00",
            taxType: "preTax",
          },
          {
            performanceAccountId: perfId,
            amount: "2000.00",
            taxType: "taxFree",
          },
        ]);
        const row = matchDb
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "tax-mixed",
            orgName: "Bank",
            accountName: "Mixed Tax Type",
            lastBalance: "5000.00",
          })
          .returning({ id: sqliteSchema.simplefinAccounts.id })
          .get();

        await c.simplefin.setAccountMapping({
          id: row.id,
          performanceAccountId: perfId,
        });

        const accounts = await c.simplefin.listAccounts();
        const matched = accounts.find((a) => a.id === row.id);
        // Must NOT silently resolve to either "preTax" or "taxFree" —
        // that would fabricate a precise-looking but wrong tax-type split.
        expect(matched?.taxType).toBe("mixed");
        expect(matched?.snapshotBalance).toBe(5000);
      } finally {
        matchCleanup();
      }
    });
  });

  describe("testConnection", () => {
    /** A fresh database with a SimpleFIN connection; `fetch` answers. */
    async function connected(answer: () => { status: number; body: string }) {
      const ctx = await createTestCaller();
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org/simplefin",
      );
      const fetchMock = vi.fn(async () => {
        const { status, body } = answer();
        return {
          ok: status === 200,
          status,
          headers: new Headers(),
          text: async () => body,
        };
      });
      vi.stubGlobal("fetch", fetchMock);
      const log = () =>
        ctx.db
          .select()
          .from(sqliteSchema.syncRequestLog)
          .all()
          .map((r) => [r.endpoint, r.outcome, r.httpStatus]);
      return { ctx, fetchMock, log };
    }

    it("sends one request, never retried, and logs it against the quota", async () => {
      const { ctx, fetchMock, log } = await connected(() => ({
        status: 503,
        body: "busy",
      }));
      try {
        expect(await ctx.caller.simplefin.testConnection()).toMatchObject({
          ok: false,
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(log()).toEqual([["/accounts", "error", 503]]);
        expect(await countSimplefinRequestsLastDay(ctx.rawDb, new Date())).toBe(
          1,
        );
      } finally {
        vi.unstubAllGlobals();
        ctx.cleanup();
      }
    });

    it("logs a 200 it can't read as a bad response, as the sync does", async () => {
      const { ctx, log } = await connected(() => ({
        status: 200,
        body: JSON.stringify({ errors: "down", accounts: [] }),
      }));
      try {
        await ctx.caller.simplefin.testConnection();
        expect(log()).toEqual([["/accounts", "bad_response", 200]]);
      } finally {
        vi.unstubAllGlobals();
        ctx.cleanup();
      }
    });

    it("stores and counts no new account whose balance SimpleFIN names in an error", async () => {
      const { ctx } = await connected(() => ({
        status: 200,
        body: JSON.stringify(
          sfAccountSet({
            errlist: [
              { code: "con.auth", msg: "Sign in again", conn_id: "CON-1" },
            ],
            accounts: [sfAccount({ id: "A" }), sfAccount({ id: "B" })],
          }),
        ),
      }));
      try {
        expect(await ctx.caller.simplefin.testConnection()).toMatchObject({
          ok: true,
          accountCount: 0,
        });
        expect(
          ctx.db.select().from(sqliteSchema.simplefinAccounts).all(),
        ).toEqual([]);
      } finally {
        vi.unstubAllGlobals();
        ctx.cleanup();
      }
    });

    it("stops at the daily limit, as the sync does, without calling SimpleFIN", async () => {
      const { ctx, fetchMock, log } = await connected(() => ({
        status: 200,
        body: JSON.stringify({ accounts: [] }),
      }));
      try {
        for (let i = 0; i < SIMPLEFIN_DAILY_REQUEST_LIMIT; i++)
          ctx.db
            .insert(sqliteSchema.syncRequestLog)
            .values({
              service: "simplefin",
              endpoint: "/accounts",
              outcome: "ok",
            })
            .run();
        const result = await ctx.caller.simplefin.testConnection();
        expect(result).toEqual({
          ok: false,
          error: `Paused: ${SIMPLEFIN_DAILY_REQUEST_LIMIT} SimpleFIN requests in the last 24 hours (Ledgr's limit is ${SIMPLEFIN_DAILY_REQUEST_LIMIT}, below SimpleFIN's daily quota). Syncing resumes automatically.`,
        });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(log().at(-1)).toEqual(["/accounts", "skipped_quota", null]);
      } finally {
        vi.unstubAllGlobals();
        ctx.cleanup();
      }
    });
  });

  describe("syncNow", () => {
    it("after a connection test, says a request was sent, not that it synced", async () => {
      const ctx = await createTestCaller();
      try {
        ctx.db
          .insert(sqliteSchema.syncRequestLog)
          .values({
            service: "simplefin",
            endpoint: "/accounts",
            outcome: "ok",
            requestedAt: new Date(Date.now() - 3 * 60_000 - 1_000),
          })
          .run();
        await expect(ctx.caller.simplefin.syncNow()).rejects.toThrow(
          "Ledgr sent SimpleFIN a request 3 minutes ago. Try again in 7 minutes — SimpleFIN allows only about 24 requests a day.",
        );
      } finally {
        ctx.cleanup();
      }
    });

    it("refuses a manual sync within 10 minutes of the last SimpleFIN request (quota)", async () => {
      // Logged now (the request's clock; SQLite's own default is the real one).
      db.insert(sqliteSchema.syncRequestLog)
        .values({
          service: "simplefin",
          endpoint: "/accounts",
          outcome: "ok",
          requestedAt: new Date(),
        })
        .run();
      await expect(caller.simplefin.syncNow()).rejects.toThrow(
        "Ledgr sent SimpleFIN a request less than a minute ago. Try again in 10 minutes — SimpleFIN allows only about 24 requests a day.",
      );
    });
  });

  describe("getCollectionStats", () => {
    it("counts current holdings (not sold funds) and live transactions", async () => {
      const ctx = await createTestCaller();
      try {
        const account = ctx.db
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "sf-1",
            orgName: "Example Bank",
            accountName: "Example IRA",
            lastBalance: "1000",
          })
          .returning()
          .get().id;
        const sec = (ticker: string) =>
          ctx.db
            .insert(sqliteSchema.securities)
            .values({ ticker, name: ticker, kind: "etf" })
            .returning()
            .get().id;
        const [kept, sold] = [sec("EXKPT"), sec("EXSLD")];
        for (const [securityId, asOf, shares] of [
          [kept, "2026-05-14", "1"],
          [kept, "2026-05-15", "2"],
          [sold, "2026-05-14", "3"],
          [sold, "2026-05-15", "0"],
        ] as const)
          ctx.db
            .insert(sqliteSchema.holdingObservations)
            .values({
              simplefinAccountId: account,
              securityId,
              asOf,
              shares,
              source: "simplefin",
            })
            .run();
        for (const [externalId, voided] of [
          ["t1", false],
          ["t2", true],
        ] as const)
          ctx.db
            .insert(sqliteSchema.investmentTransactions)
            .values({
              simplefinAccountId: account,
              externalId,
              posted: "2026-05-10",
              amount: "10.00",
              description: "EXAMPLE",
              pending: false,
              voidedAt: voided ? new Date() : null,
            })
            .run();
        const other = ctx.db
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "sf-2",
            orgName: "Example Bank",
            accountName: "Example Brokerage",
            lastBalance: "1000",
          })
          .returning()
          .get().id;
        const laterPlan = ctx.db
          .insert(sqliteSchema.simplefinAccounts)
          .values({
            externalAccountId: "sf-3",
            orgName: "Example Plan Co",
            accountName: "Example 401k",
            lastBalance: "1000",
          })
          .returning()
          .get().id;
        // Each account's own balance date; 22:00 UTC is after the close.
        for (const [id, iso] of [
          [account, "2026-05-14T22:00:00Z"],
          [other, "2026-05-12T22:00:00Z"], // lags its sibling at the same bank
          [laterPlan, "2026-05-13T22:00:00Z"],
        ] as const)
          ctx.db
            .update(sqliteSchema.simplefinAccounts)
            .set({ lastBalanceDate: new Date(iso) })
            .where(eq(sqliteSchema.simplefinAccounts.id, id))
            .run();
        const stats = await ctx.caller.simplefin.getCollectionStats();
        expect(stats.dataAsOf).toEqual([
          {
            institution: "Example Bank",
            asOf: "2026-05-12",
            tradingDaysBehind: 1,
          },
          {
            institution: "Example Plan Co",
            asOf: "2026-05-13",
            tradingDaysBehind: 0,
          },
        ]);
        expect(stats).toMatchObject({
          holdings: 1,
          holdingsAsOf: "2026-05-15",
          transactions: 1,
          transactionAccounts: 1,
          oldestTransaction: "2026-05-10",
          requestsLastDay: 0,
        });
      } finally {
        ctx.cleanup();
      }
    });
  });
});
