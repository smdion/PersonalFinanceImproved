import "../helpers/setup-mocks";
import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
} from "vitest";
import { randomBytes } from "node:crypto";
import { createTestDb, type TestDbContext } from "../helpers/db-harness";

vi.mock("@/lib/simplefin/client", () => ({
  getAccounts: vi.fn(),
  isSimplefinReplayMode: () => false,
}));
// The real loan write, wrapped so a test can make it fail once.
vi.mock("@/server/services/sync/loan-feed", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/sync/loan-feed")>();
  return {
    ...actual,
    applyLoanFeedBalances: vi.fn(actual.applyLoanFeedBalances),
  };
});

// ENCRYPTION_KEY must be set before crypto.ts is imported (transitively via
// sync.ts) so encryptJson/decryptJson have a real key to work with.
const TEST_ENCRYPTION_KEY = randomBytes(32).toString("base64");
let originalKey: string | undefined;
beforeAll(() => {
  originalKey = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
});
afterAll(() => {
  if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = originalKey;
});

import { getAccounts, type SimplefinAccount } from "@/lib/simplefin/client";
import { applyLoanFeedBalances } from "@/server/services/sync/loan-feed";
import { eq } from "drizzle-orm";
import {
  getSimplefinConnection,
  saveSimplefinConnection,
  removeSimplefinConnection,
  runSimplefinSync,
  recomputeTodaySnapshotFromLocal,
  hasSyncedToday,
  getSimplefinLastError,
  MAX_PARTIAL_SYNC_RETRIES_PER_DAY,
} from "@/server/services/sync/simplefin/sync";
import { upsertSimplefinAccounts } from "@/server/services/sync/simplefin/accounts";

const mockGetAccounts = vi.mocked(getAccounts);

/** An account as SimpleFIN sends one with nothing but a balance. */
function bare(
  a: Pick<SimplefinAccount, "id" | "name" | "balance" | "orgName">,
): SimplefinAccount {
  return { ...a, balanceDate: null, holdings: null, transactions: [] };
}

/** An answer with no untrusted balance. */
const healthy = (accounts: SimplefinAccount[]) => ({
  accounts,
  accountIdsWithUntrustedBalance: [],
});

describe("simplefin/sync", () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(() => ctx.cleanup());

  /**
   * runSimplefinSync now compares each fetch's account ids against every
   * currently-included account to detect a partial (missing-account) sync
   * — see the "partial sync" tests below. Since simplefin_accounts is
   * shared across every test in this file, a test that wants a clean full
   * sync (no accounts "unexpectedly missing") must first exclude whatever
   * earlier tests left included, or its own narrower fetch would itself
   * look like a partial sync.
   */
  async function excludeAllCurrentlyIncluded() {
    await ctx.rawDb
      .update(ctx.appSchema.simplefinAccounts)
      .set({ isIncluded: false })
      .where(eq(ctx.schema.simplefinAccounts.isIncluded, true));
  }

  beforeEach(() => {
    mockGetAccounts.mockReset();
  });

  describe("saveSimplefinConnection / getSimplefinConnection", () => {
    it("stores the access URL encrypted at rest and reads it back", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://user:pass@bridge.simplefin.org",
      );
      const conn = await getSimplefinConnection(ctx.rawDb);
      expect(conn).not.toBeNull();
      // Config column must never hold the plaintext access URL directly.
      expect(JSON.stringify(conn!.config)).not.toContain(
        "bridge.simplefin.org",
      );
      expect(conn!.config).toHaveProperty("v", 1);
    });

    it("upserts on a second save rather than creating a duplicate row", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://a:b@bridge.simplefin.org",
      );
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://c:d@bridge.simplefin.org",
      );
      const rows = ctx.db
        .select()
        .from(ctx.schema.apiConnections)
        .all()
        .filter((r) => r.service === "simplefin");
      expect(rows).toHaveLength(1);
    });
  });

  describe("removeSimplefinConnection", () => {
    it("deletes the connection row", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://x:y@bridge.simplefin.org",
      );
      await removeSimplefinConnection(ctx.rawDb);
      expect(await getSimplefinConnection(ctx.rawDb)).toBeNull();
    });
  });

  describe("runSimplefinSync", () => {
    it("throws when no connection is configured", async () => {
      await removeSimplefinConnection(ctx.rawDb);
      await expect(runSimplefinSync(ctx.rawDb, new Date())).rejects.toThrow(
        /No SimpleFIN connection configured/,
      );
    });

    it("sums balances across accounts and writes a snapshot for today", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "a1",
            name: "Checking",
            balance: 1200.5,
            orgName: "Sum Bank",
          }),
          bare({
            id: "a2",
            name: "Savings",
            balance: 340.25,
            orgName: "Sum Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });

      const asOfDate = new Date(2026, 0, 15); // local Jan 15, 2026
      const result = await runSimplefinSync(ctx.rawDb, asOfDate);

      expect(result.accountCount).toBe(2);
      expect(result.totalBalance).toBeCloseTo(1540.75);
      expect(result.snapshotDate).toBe("2026-01-15");

      const rows = ctx.db
        .select()
        .from(ctx.schema.simplefinBalanceSnapshots)
        .all();
      expect(rows).toHaveLength(1);
      expect(Number(rows[0]!.totalBalance)).toBeCloseTo(1540.75);
      expect(rows[0]!.accountCount).toBe(2);
    });

    it("upserts the same day's row instead of duplicating on a second sync", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      const asOfDate = new Date(2026, 1, 1);

      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "sync2-1",
            name: "Checking",
            balance: 100,
            orgName: "Upsert Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      await runSimplefinSync(ctx.rawDb, asOfDate);

      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "sync2-1",
            name: "Checking",
            balance: 250,
            orgName: "Upsert Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      const second = await runSimplefinSync(ctx.rawDb, asOfDate);

      expect(second.totalBalance).toBe(250);
      const rows = ctx.db
        .select()
        .from(ctx.schema.simplefinBalanceSnapshots)
        .all()
        .filter((r) => r.snapshotDate === "2026-02-01");
      expect(rows).toHaveLength(1);
      expect(Number(rows[0]!.totalBalance)).toBe(250);
    });

    it("an account the answer names in an error keeps its last balance and its date", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      const fetchOnce = (balance: number, day: number, erroredIds: string[]) =>
        mockGetAccounts.mockResolvedValueOnce({
          accounts: [
            {
              ...bare({
                id: "err-1",
                name: "Checking",
                balance,
                orgName: "Errored Bank",
              }),
              balanceDate: new Date(Date.UTC(2026, 1, day)),
            },
          ],
          providerErrors: erroredIds.length > 0 ? ["Sign in again"] : [],
          accountIdsWithErrors: erroredIds,
          accountIdsWithUntrustedBalance: erroredIds,
          errorScope: [],
        });
      fetchOnce(800, 5, []);
      await runSimplefinSync(ctx.rawDb, new Date(2026, 1, 5));

      fetchOnce(0, 20, ["err-1"]);
      const result = await runSimplefinSync(ctx.rawDb, new Date(2026, 1, 20));

      expect(result.totalBalance).toBe(800);
      const [row] = ctx.db
        .select()
        .from(ctx.schema.simplefinAccounts)
        .all()
        .filter((r) => r.externalAccountId === "err-1");
      expect(Number(row!.lastBalance)).toBe(800);
      expect(row!.lastBalanceDate).toEqual(new Date(Date.UTC(2026, 1, 5)));
      expect(row!.lastSeenAt).toEqual(new Date(2026, 1, 20));
    });

    it("a loan feed's balance reaches its loan unless the balance is untrusted", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      const [loan] = await ctx.rawDb
        .insert(ctx.appSchema.mortgageLoans)
        .values({
          name: "Example Loan",
          isActive: true,
          interestRate: "0.03",
          termYears: 30,
          originalLoanAmount: "300000",
          firstPaymentDate: "2020-01-01",
          principalAndInterest: "1264.81",
          propertyValuePurchase: "350000",
        })
        .returning();
      await ctx.rawDb.insert(ctx.appSchema.simplefinAccounts).values({
        externalAccountId: "loan-1",
        orgName: "Example Servicer",
        accountName: "Mortgage",
        lastBalance: "-200000",
        linkedLoanId: loan!.id,
      });
      const fetchOnce = (
        balance: number,
        errors: string[],
        untrusted: string[],
      ) =>
        mockGetAccounts.mockResolvedValueOnce({
          accounts: [
            bare({
              id: "loan-1",
              name: "Mortgage",
              balance,
              orgName: "Example Servicer",
            }),
          ],
          providerErrors: [],
          accountIdsWithErrors: errors,
          accountIdsWithUntrustedBalance: untrusted,
          errorScope: [],
        });
      const loanBalance = () =>
        Number(
          ctx.db
            .select()
            .from(ctx.schema.mortgageLoans)
            .all()
            .find((l) => l.id === loan!.id)!.apiBalance,
        );

      // A bad transaction leaves the balance trusted.
      fetchOnce(-199000, ["loan-1"], []);
      await runSimplefinSync(ctx.rawDb, new Date(2026, 1, 12));
      expect(loanBalance()).toBe(199000);

      fetchOnce(0, ["loan-1"], ["loan-1"]);
      await runSimplefinSync(ctx.rawDb, new Date(2026, 1, 13));
      expect(loanBalance()).toBe(199000);
    });

    it("a write failing after the account upsert leaves every balance as it was", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      const fetchOnce = (balance: number) =>
        mockGetAccounts.mockResolvedValueOnce({
          accounts: [
            bare({
              id: "tx-1",
              name: "Checking",
              balance,
              orgName: "Rollback Bank",
            }),
          ],
          providerErrors: [],
          accountIdsWithErrors: [],
          accountIdsWithUntrustedBalance: [],
          errorScope: [],
        });
      fetchOnce(100);
      await runSimplefinSync(ctx.rawDb, new Date(2026, 1, 10));

      fetchOnce(999);
      vi.mocked(applyLoanFeedBalances).mockRejectedValueOnce(
        new Error("disk full"),
      );
      await expect(
        runSimplefinSync(ctx.rawDb, new Date(2026, 1, 11)),
      ).rejects.toThrow("disk full");

      const [row] = ctx.db
        .select()
        .from(ctx.schema.simplefinAccounts)
        .all()
        .filter((r) => r.externalAccountId === "tx-1");
      expect(Number(row!.lastBalance)).toBe(100);
      const snapshots = ctx.db
        .select()
        .from(ctx.schema.simplefinBalanceSnapshots)
        .all()
        .filter((r) => r.snapshotDate === "2026-02-11");
      expect(snapshots).toHaveLength(0);
      // Not marked synced (the next tick retries), and the error is kept.
      const conn = await getSimplefinConnection(ctx.rawDb);
      expect(conn!.lastSyncedAt).toEqual(new Date(2026, 1, 10));
      expect(await getSimplefinLastError(ctx.rawDb)).toContain("disk full");
    });

    it("updates apiConnections.lastSyncedAt on success", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });

      await runSimplefinSync(ctx.rawDb, new Date(2026, 2, 1));

      const after = await getSimplefinConnection(ctx.rawDb);
      expect(after!.lastSyncedAt).not.toBeNull();
    });

    it("propagates a typed error from the SimpleFIN client without writing a snapshot", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      mockGetAccounts.mockRejectedValueOnce(
        new Error("Authentication failed (401)"),
      );

      await expect(
        runSimplefinSync(ctx.rawDb, new Date(2026, 3, 1)),
      ).rejects.toThrow(/Authentication failed/);

      const rows = ctx.db
        .select()
        .from(ctx.schema.simplefinBalanceSnapshots)
        .all()
        .filter((r) => r.snapshotDate === "2026-04-01");
      expect(rows).toHaveLength(0);
    });

    it("records the failure message via getSimplefinLastError, and clears it on the next successful sync", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      mockGetAccounts.mockRejectedValueOnce(new Error("Connection refused"));
      await expect(
        runSimplefinSync(ctx.rawDb, new Date(2026, 3, 2)),
      ).rejects.toThrow(/Connection refused/);
      expect(await getSimplefinLastError(ctx.rawDb)).toBe("Connection refused");

      await excludeAllCurrentlyIncluded();
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      await runSimplefinSync(ctx.rawDb, new Date(2026, 3, 3));
      expect(await getSimplefinLastError(ctx.rawDb)).toBeNull();
    });

    it("records non-fatal providerErrors even though the sync itself succeeds", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "provErr-1",
            name: "Checking",
            balance: 10,
            orgName: "Warning Bank",
          }),
        ],
        providerErrors: ["Institution X needs re-authentication"],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });

      const result = await runSimplefinSync(ctx.rawDb, new Date(2026, 3, 4));

      expect(result.providerErrors).toEqual([
        "Institution X needs re-authentication",
      ]);
      expect(await getSimplefinLastError(ctx.rawDb)).toBe(
        "Institution X needs re-authentication",
      );
    });

    // Critical assertion (per plan): this is the one test that would catch a
    // decimal-string-concatenation regression in the summation, since it
    // requires a real numeric sum across mixed included/excluded accounts
    // read back from the DB's decimal column rather than the client's number.
    it("sums only accounts currently marked included, as a real number not a concatenated string", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      const asOfDate = new Date(2026, 4, 1);

      // Seed: exclude "excluded-1" before the sync that would otherwise sum it in.
      await upsertSimplefinAccounts(
        ctx.rawDb,
        healthy([
          bare({
            id: "excluded-1",
            name: "Old Credit Card",
            balance: 999.99,
            orgName: "Included Bank",
          }),
        ]),
        new Date(),
      );
      await ctx.rawDb
        .update(ctx.appSchema.simplefinAccounts)
        .set({ isIncluded: false })
        .where(
          eq(ctx.schema.simplefinAccounts.externalAccountId, "excluded-1"),
        );

      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "excluded-1",
            name: "Old Credit Card",
            balance: 999.99,
            orgName: "Included Bank",
          }),
          bare({
            id: "included-1",
            name: "Checking",
            balance: 100.5,
            orgName: "Included Bank",
          }),
          bare({
            id: "included-2",
            name: "Savings",
            balance: 25.25,
            orgName: "Included Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });

      const result = await runSimplefinSync(ctx.rawDb, asOfDate);

      expect(result.accountCount).toBe(2);
      expect(typeof result.totalBalance).toBe("number");
      expect(result.totalBalance).toBeCloseTo(125.75);
      expect(result.totalBalance).not.toBe("100.5025.25"); // string-concat regression guard
    });

    it("treats an account silently missing from the response as a partial sync: keeps its stale balance in the total, warns, and does not advance lastSyncedAt", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();

      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "partial-1",
            name: "Checking",
            balance: 100,
            orgName: "Bank",
          }),
          bare({
            id: "partial-2",
            name: "Savings",
            balance: 50,
            orgName: "Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      const firstDate = new Date(2026, 6, 1);
      await runSimplefinSync(ctx.rawDb, firstDate);
      const afterFirst = await getSimplefinConnection(ctx.rawDb);

      // Second sync only returns partial-1 — partial-2 silently missing,
      // no explicit provider error.
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "partial-1",
            name: "Checking",
            balance: 110,
            orgName: "Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      const secondDate = new Date(2026, 6, 2);
      const result = await runSimplefinSync(ctx.rawDb, secondDate);

      // Total still includes partial-2's stale (last-known) balance.
      expect(result.accountCount).toBe(2);
      expect(result.totalBalance).toBeCloseTo(160);
      expect(result.providerErrors).toEqual([
        "1 of 2 linked accounts didn't respond this sync (will retry): Bank Savings",
      ]);
      expect(await getSimplefinLastError(ctx.rawDb)).toContain(
        "1 of 2 linked accounts didn't respond",
      );

      // lastSyncedAt must NOT have advanced to secondDate.
      const afterSecond = await getSimplefinConnection(ctx.rawDb);
      expect(afterSecond!.lastSyncedAt).toEqual(afterFirst!.lastSyncedAt);
    });

    it("gives up retrying after MAX_PARTIAL_SYNC_RETRIES_PER_DAY same-day attempts, advancing lastSyncedAt anyway", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();

      // Full sync on day 0 — lastSyncedAt should stay pinned here through
      // every partial attempt on day 1, until the retry cap is hit.
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "cap-1",
            name: "Checking",
            balance: 100,
            orgName: "Retry Bank",
          }),
          bare({
            id: "cap-2",
            name: "Savings",
            balance: 50,
            orgName: "Retry Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      const day0 = new Date(2026, 6, 10);
      await runSimplefinSync(ctx.rawDb, day0);

      // Day 1: cap-2 missing every time — simulates the hourly cron
      // retrying a genuinely-broken account across the same calendar day.
      const day1 = new Date(2026, 6, 11);
      for (let i = 0; i < MAX_PARTIAL_SYNC_RETRIES_PER_DAY - 1; i++) {
        mockGetAccounts.mockResolvedValueOnce({
          accounts: [
            bare({
              id: "cap-1",
              name: "Checking",
              balance: 100,
              orgName: "Retry Bank",
            }),
          ],
          providerErrors: [],
          accountIdsWithErrors: [],
          accountIdsWithUntrustedBalance: [],
          errorScope: [],
        });
        await runSimplefinSync(ctx.rawDb, day1);
        const stillPending = await getSimplefinConnection(ctx.rawDb);
        expect(stillPending!.lastSyncedAt).toEqual(day0);
      }

      // Final attempt hits the cap — gives up and advances to day1.
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [
          bare({
            id: "cap-1",
            name: "Checking",
            balance: 100,
            orgName: "Retry Bank",
          }),
        ],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      await runSimplefinSync(ctx.rawDb, day1);
      const after = await getSimplefinConnection(ctx.rawDb);
      expect(after!.lastSyncedAt).toEqual(day1);
      // The warning is still visible even though retries gave up.
      expect(await getSimplefinLastError(ctx.rawDb)).toContain(
        "didn't respond",
      );
    });
  });

  describe("hasSyncedToday", () => {
    it("is false when there is no connection configured", async () => {
      await removeSimplefinConnection(ctx.rawDb);
      expect(await hasSyncedToday(ctx.rawDb, new Date(2026, 5, 10))).toBe(
        false,
      );
    });

    it("is false when the connection has never synced", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      expect(await hasSyncedToday(ctx.rawDb, new Date(2026, 5, 10))).toBe(
        false,
      );
    });

    it("is true only on the same local calendar day as the last real sync, and does not follow the zero-API-cost local-recompute path", async () => {
      await saveSimplefinConnection(
        ctx.rawDb,
        "https://u:p@bridge.simplefin.org",
      );
      await excludeAllCurrentlyIncluded();
      mockGetAccounts.mockResolvedValueOnce({
        accounts: [],
        providerErrors: [],
        accountIdsWithErrors: [],
        accountIdsWithUntrustedBalance: [],
        errorScope: [],
      });
      const asOfDate = new Date(2026, 5, 10);
      await runSimplefinSync(ctx.rawDb, asOfDate);

      expect(await hasSyncedToday(ctx.rawDb, asOfDate)).toBe(true);
      expect(await hasSyncedToday(ctx.rawDb, new Date(2026, 5, 11))).toBe(
        false,
      );

      // recomputeTodaySnapshotFromLocal writes simplefin_balance_snapshots
      // but never touches api_connections.lastSyncedAt — hasSyncedToday
      // must not be fooled by that table into skipping a real sync.
      await recomputeTodaySnapshotFromLocal(ctx.rawDb, new Date(2026, 5, 11));
      expect(await hasSyncedToday(ctx.rawDb, new Date(2026, 5, 11))).toBe(
        false,
      );
    });
  });

  describe("upsertSimplefinAccounts", () => {
    it("defaults a brand-new account to included", async () => {
      const {
        written: [row],
      } = await upsertSimplefinAccounts(
        ctx.rawDb,
        healthy([
          bare({
            id: "new-acct-1",
            name: "New Account",
            balance: 50,
            orgName: "Bank",
          }),
        ]),
        new Date(),
      );
      expect(row!.isIncluded).toBe(true);
      expect(row!.lastBalance).toBe(50);
    });

    it("stores no row for a new account the answer names in an error", async () => {
      const result = await upsertSimplefinAccounts(
        ctx.rawDb,
        {
          accounts: [
            bare({
              id: "new-errored-1",
              name: "New Account",
              balance: 0,
              orgName: "Bank",
            }),
          ],
          accountIdsWithUntrustedBalance: ["new-errored-1"],
        },
        new Date(),
      );
      expect(result).toEqual({ written: [], held: [] });
      expect(
        ctx.db
          .select()
          .from(ctx.schema.simplefinAccounts)
          .all()
          .filter((r) => r.externalAccountId === "new-errored-1"),
      ).toEqual([]);
    });

    it("preserves a manually-excluded account's flag across re-upserts, but refreshes its balance", async () => {
      await upsertSimplefinAccounts(
        ctx.rawDb,
        healthy([
          bare({
            id: "toggle-1",
            name: "Toggle Me",
            balance: 10,
            orgName: "Bank",
          }),
        ]),
        new Date(),
      );
      await ctx.rawDb
        .update(ctx.appSchema.simplefinAccounts)
        .set({ isIncluded: false })
        .where(eq(ctx.schema.simplefinAccounts.externalAccountId, "toggle-1"));

      const {
        written: [row],
      } = await upsertSimplefinAccounts(
        ctx.rawDb,
        healthy([
          bare({
            id: "toggle-1",
            name: "Toggle Me",
            balance: 99,
            orgName: "Bank",
          }),
        ]),
        new Date(),
      );

      expect(row!.isIncluded).toBe(false);
      expect(row!.lastBalance).toBe(99);
    });
  });

  describe("recomputeTodaySnapshotFromLocal", () => {
    it("sums included accounts from local data without calling the SimpleFIN client", async () => {
      // Table is shared across this file's tests, so assert against a
      // delta rather than an absolute count: seed two new accounts, exclude
      // one, and confirm the total moves by exactly the included account's
      // balance relative to whatever was already in the table.
      const before = await recomputeTodaySnapshotFromLocal(
        ctx.rawDb,
        new Date(2026, 5, 1),
      );

      await upsertSimplefinAccounts(
        ctx.rawDb,
        healthy([
          bare({ id: "local-1", name: "A", balance: 40, orgName: "Bank" }),
          bare({ id: "local-2", name: "B", balance: 60, orgName: "Bank" }),
        ]),
        new Date(),
      );
      await ctx.rawDb
        .update(ctx.appSchema.simplefinAccounts)
        .set({ isIncluded: false })
        .where(eq(ctx.schema.simplefinAccounts.externalAccountId, "local-2"));

      mockGetAccounts.mockReset();
      const asOfDate = new Date(2026, 5, 1);
      const result = await recomputeTodaySnapshotFromLocal(ctx.rawDb, asOfDate);

      expect(mockGetAccounts).not.toHaveBeenCalled();
      expect(result.accountCount).toBe(before.accountCount + 1);
      expect(result.totalBalance).toBeCloseTo(before.totalBalance + 40);
      expect(result.snapshotDate).toBe("2026-06-01");

      const rows = ctx.db
        .select()
        .from(ctx.schema.simplefinBalanceSnapshots)
        .all()
        .filter((r) => r.snapshotDate === "2026-06-01");
      expect(rows).toHaveLength(1);
      expect(Number(rows[0]!.totalBalance)).toBeCloseTo(
        before.totalBalance + 40,
      );
    });
  });
});
