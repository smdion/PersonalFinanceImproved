/**
 * Investment transactions and holdings as the investments router reads
 * them: read-time kinds, transfer matching, money already recorded as
 * moved, snapshot flows and permissions. Invented accounts and rows only.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  createViewerSessionWithPermissions,
  viewerSession,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { REDACTED_MEDICAL_DESCRIPTION } from "@/server/services/sync/simplefin/ingest";
import {
  loadClassifiedTransactions,
  loadLatestHoldings,
} from "@/server/data/investments";
import { investmentsRouter } from "@/server/routers/investments";

const createTestCaller = createTestCallerFor({
  investments: investmentsRouter,
});

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10); // lint-violation-ok: test fixture dates, compared only to each other

/** The file's today: a month after the holdings below were last reported
 *  (mid-May), so they read as stale. */
const TODAY = new Date("2026-06-15T18:00:00.000Z");

describe("investments router", () => {
  let ctx: Awaited<ReturnType<typeof createTestCaller>>;
  let brokerageId: number;
  let hsaId: number;
  const tx: Record<string, number> = {};

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
    ctx = await createTestCaller();
    const db = ctx.db;
    const perf = (accountType: string, label: string) =>
      db
        .insert(sqliteSchema.performanceAccounts)
        .values({
          institution: "Example Bank",
          accountType,
          accountLabel: label,
          ownershipType: "individual",
          parentCategory: "Retirement",
        })
        .returning()
        .get().id;
    const sf = (externalAccountId: string, linked: number) =>
      db
        .insert(sqliteSchema.simplefinAccounts)
        .values({
          externalAccountId,
          orgName: "Example Bank",
          accountName: externalAccountId,
          lastBalance: "10000",
          linkedPerformanceAccountId: linked,
        })
        .returning()
        .get().id;
    brokerageId = sf("sf-ira", perf("ira", "Example IRA"));
    hsaId = sf("sf-hsa", perf("hsa", "Example HSA"));

    const insert = (
      key: string,
      account: number,
      description: string,
      amount: number,
      extra: Partial<
        typeof sqliteSchema.investmentTransactions.$inferInsert
      > = {},
    ) => {
      tx[key] = db
        .insert(sqliteSchema.investmentTransactions)
        .values({
          simplefinAccountId: account,
          externalId: key,
          posted: daysAgo(3),
          amount: amount.toFixed(2),
          description,
          pending: false,
          ...extra,
        })
        .returning()
        .get().id;
    };
    insert("div", brokerageId, "DIVIDEND", 12);
    insert("mystery1", brokerageId, "ZZZ PAYROLL 01", 250);
    insert("mystery2", brokerageId, "ZZZ PAYROLL 02", 250);
    insert("hsa-out", hsaId, "ZZZ TRANSFER EXAMPLE CLINIC", -60);
    insert("locked", hsaId, REDACTED_MEDICAL_DESCRIPTION, -40, {
      kindOverride: "withdrawal",
    });
    insert("old-voided", brokerageId, "ZZZ OLD", 5, { voidedAt: new Date() });

    const sec = (ticker: string, name: string) =>
      db
        .insert(sqliteSchema.securities)
        .values({ ticker, name, kind: "mutual_fund" })
        .returning()
        .get().id;
    const fund = sec("EXMPX", "Example Index Fund");
    const sold = sec("EXSLX", "Example Sold Fund");
    const obs = (securityId: number, asOf: string, shares: string) =>
      db
        .insert(sqliteSchema.holdingObservations)
        .values({
          simplefinAccountId: brokerageId,
          securityId,
          asOf,
          shares,
          reportedMarketValue: "100.00",
          source: "simplefin",
        })
        .run();
    obs(fund, "2026-05-14", "9");
    obs(fund, "2026-05-15", "10");
    obs(sold, "2026-05-14", "4");
    obs(sold, "2026-05-15", "0");
    // Sold and simply no longer listed (no 0-share row): must not linger.
    const dropped = sec("EXDRX", "Example Dropped Fund");
    obs(dropped, "2026-05-14", "3");
  });

  afterAll(() => {
    ctx.cleanup();
    vi.useRealTimers();
  });

  // The loaders take the app's database: the caller's own (rawDb), which on
  // PostgreSQL hands back Date columns as the app reads them.
  type AppDb = Parameters<typeof loadLatestHoldings>[0];
  const db = (): AppDb => ctx.rawDb;
  const listTransactions = (
    filter: Parameters<typeof loadClassifiedTransactions>[1] = {},
  ) => loadClassifiedTransactions(db(), filter);

  it("lists the latest holdings per account, leaving out sold and no-longer-listed funds", async () => {
    const holdings = await loadLatestHoldings(db());
    expect(holdings).toHaveLength(1);
    expect(holdings[0]).toMatchObject({
      ticker: "EXMPX",
      shares: 10,
      asOf: "2026-05-15",
      simplefinAccountId: brokerageId,
    });
  });

  it("lists transactions with their read-time kind, hiding voided rows", async () => {
    const rows = await listTransactions({});
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(tx.div!)).toMatchObject({
      kind: "dividend",
      source: "built_in",
    });
    expect(byId.get(tx.locked!)).toMatchObject({
      kind: "withdrawal",
      source: "locked",
    });
    expect(byId.has(tx["old-voided"]!)).toBe(false);
  });

  it("flags rows no rule could place", async () => {
    const queue = (await listTransactions({})).filter((r) => r.uncertain);
    expect(queue.map((r) => r.id).sort()).toEqual(
      [tx.mystery1!, tx.mystery2!, tx["hsa-out"]!].sort(),
    );
  });

  it("judges a small fee against the balance at the time, not today's", async () => {
    const plan = ctx.db
      .insert(sqliteSchema.simplefinAccounts)
      .values({
        externalAccountId: "sf-plan",
        orgName: "Voya Financial",
        accountName: "Example Plan",
        lastBalance: "1000",
      })
      .returning()
      .get().id;
    const balance = (day: string, amount: string) =>
      ctx.db
        .insert(sqliteSchema.simplefinAccountBalances)
        .values({
          simplefinAccountId: plan,
          balanceDate: new Date(`${day}T12:00:00Z`),
          balance: amount,
        })
        .run();
    balance(daysAgo(10), "100000"); // fee was 0.05% of the balance then
    balance(daysAgo(1), "1000"); // 5% of today's balance
    const fee = ctx.db
      .insert(sqliteSchema.investmentTransactions)
      .values({
        simplefinAccountId: plan,
        externalId: "fee",
        posted: daysAgo(5),
        amount: "-50.00",
        description: "Example Target Fund",
        pending: false,
      })
      .returning()
      .get().id;
    const rows = await listTransactions({});
    const row = rows.find((r) => r.id === fee);
    expect(row).toMatchObject({ kind: "fee", uncertain: false });
  });

  it("reports holdings an account stopped sending", async () => {
    const health = await ctx.caller.investments.computeHealth();
    expect(health.issues).toContainEqual(
      expect.objectContaining({
        account: "Example Bank sf-ira",
        kind: "holdings_stale",
      }),
    );
  });

  it("splits only when stored transactions reach back to the snapshot", async () => {
    // No complete ingest recorded yet → coverage unknown.
    expect(
      (
        await ctx.caller.investments.computeSnapshotFlows({
          since: daysAgo(10),
        })
      ).covered,
    ).toBe(false);
    ctx.db
      .insert(sqliteSchema.appSettings)
      .values({
        key: "simplefin_investments_first_synced_at",
        value: new Date().toISOString(),
      })
      .run();
    const recent = await ctx.caller.investments.computeSnapshotFlows({
      since: daysAgo(10),
    });
    expect(recent.covered).toBe(true);
    expect(recent.recent.length).toBeLessThanOrEqual(3);
    expect(
      recent.recent.every((r) => !("description" in r) && r.label.length > 0),
    ).toBe(true);
    // A snapshot older than SimpleFIN's 90-day window can't be split.
    expect(
      (
        await ctx.caller.investments.computeSnapshotFlows({
          since: daysAgo(120),
        })
      ).covered,
    ).toBe(false);
  });

  it("recent activity leaves out feeds that aren't counted", async () => {
    const unlinked = ctx.db
      .insert(sqliteSchema.simplefinAccounts)
      .values({
        externalAccountId: "sf-unlinked-recent",
        orgName: "Elsewhere Bank",
        accountName: "Checking",
        lastBalance: "100",
      })
      .returning()
      .get().id;
    const id = ctx.db
      .insert(sqliteSchema.investmentTransactions)
      .values({
        simplefinAccountId: unlinked,
        externalId: "t-unlinked",
        posted: daysAgo(0),
        amount: "500.00",
        description: "DEPOSIT",
        pending: false,
      })
      .returning()
      .get().id;
    const flows = await ctx.caller.investments.computeSnapshotFlows({
      since: daysAgo(10),
    });
    expect(flows.recent.some((r) => r.id === id)).toBe(false);
  });

  it("pairs a move between two of the household's accounts as a transfer", async () => {
    const db = ctx.db;
    const account = (externalAccountId: string, label: string) => {
      const perf = db
        .insert(sqliteSchema.performanceAccounts)
        .values({
          institution: "Example Broker",
          accountType: "brokerage",
          accountLabel: label,
          ownershipType: "individual",
          parentCategory: "Portfolio",
        })
        .returning()
        .get().id;
      return db
        .insert(sqliteSchema.simplefinAccounts)
        .values({
          externalAccountId,
          orgName: "Example Broker",
          accountName: externalAccountId,
          lastBalance: "5000",
          linkedPerformanceAccountId: perf,
        })
        .returning()
        .get().id;
    };
    const from = account("sf-move-plan", "Example Plan");
    const to = account("sf-move-taxable", "Example Taxable");
    const row = (
      simplefinAccountId: number,
      externalId: string,
      posted: string,
      amount: string,
      description: string,
    ) =>
      db
        .insert(sqliteSchema.investmentTransactions)
        .values({
          simplefinAccountId,
          externalId,
          posted,
          amount,
          description,
          pending: false,
        })
        .returning()
        .get().id;
    const out = row(from, "t-out", daysAgo(6), "-1234.56", "TRANSFER OUT");
    const into = row(to, "t-in", daysAgo(4), "1234.56", "TRANSFER IN");
    const other = row(to, "t-dep", daysAgo(4), "99.00", "DEPOSIT");

    const rows = await listTransactions({});
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(out)).toMatchObject({
      kind: "transfer",
      source: "transfer_match",
      transfer: { pairId: into, conversion: false },
    });
    expect(byId.get(into)).toMatchObject({
      kind: "transfer",
      transfer: { pairId: out },
    });
    expect(byId.get(other)).toMatchObject({
      kind: "contribution",
      transfer: null,
    });

    // The pair still holds when only the receiving account is listed.
    const recent = await listTransactions({
      simplefinAccountId: to,
    });
    expect(recent.find((r) => r.id === into)?.kind).toBe("transfer");
    expect(recent.some((r) => r.id === out)).toBe(false);

    // A row ingest locked is never re-labelled as a transfer.
    db.update(sqliteSchema.investmentTransactions)
      .set({ kindOverride: "withdrawal" })
      .where(eq(sqliteSchema.investmentTransactions.id, out))
      .run();
    const after = await listTransactions({});
    expect(after.find((r) => r.id === into)?.kind).toBe("contribution");
    expect(after.find((r) => r.id === out)?.source).toBe("locked");
  });

  it("leaves out a deposit Performance already records as moved in", async () => {
    const db = ctx.db;
    const perf = (label: string) =>
      db
        .insert(sqliteSchema.performanceAccounts)
        .values({
          institution: "Example Broker",
          accountType: "brokerage",
          accountLabel: label,
          ownershipType: "individual",
          parentCategory: "Portfolio",
        })
        .returning()
        .get().id;
    const into = perf("Example Receiving");
    const from = perf("Example Old Plan");
    const year = Number(daysAgo(4).slice(0, 4));
    for (const [id, rollovers] of [
      [into, "900"],
      [from, "-900"],
    ] as const)
      db.insert(sqliteSchema.accountPerformance)
        .values({
          year,
          institution: "Example Broker",
          accountLabel: `acct ${id}`,
          beginningBalance: "0",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "0",
          rollovers,
          parentCategory: "Portfolio",
          performanceAccountId: id,
        })
        .run();
    const sf = db
      .insert(sqliteSchema.simplefinAccounts)
      .values({
        externalAccountId: "sf-receiving",
        orgName: "Example Broker",
        accountName: "sf-receiving",
        lastBalance: "900",
        linkedPerformanceAccountId: into,
      })
      .returning()
      .get().id;
    const dep = db
      .insert(sqliteSchema.investmentTransactions)
      .values({
        simplefinAccountId: sf,
        externalId: "rcv-1",
        posted: daysAgo(4),
        amount: "900.00",
        description: "DEPOSIT",
        pending: false,
      })
      .returning()
      .get().id;
    const rows = await listTransactions({});
    expect(rows.find((r) => r.id === dep)?.recordedMoveFrom).toMatch(
      /Example Old Plan/,
    );
    // A Performance fill leaves it out instead of counting new money.
    const fill = await ctx.caller.investments.listPerformanceSuggestions({
      year,
    });
    const receiving = fill.accounts.find((x) =>
      x.leftOut?.from.includes("Example Old Plan"),
    );
    expect(receiving).toMatchObject({
      leftOut: { amount: 900 },
      added: { contributions: 0 },
    });
  });

  it("requires the portfolio permission for transaction-level detail", async () => {
    for (const session of [
      viewerSession,
      createViewerSessionWithPermissions(["sync"]),
    ]) {
      const other = await createTestCaller(session);
      try {
        await expect(
          other.caller.investments.computeHealth(),
        ).rejects.toThrow();
        await expect(
          other.caller.investments.computeSnapshotFlows({
            since: "2026-01-01",
          }),
        ).rejects.toThrow();
        await expect(
          other.caller.investments.computeAccountInsights(),
        ).rejects.toThrow();
        await expect(
          other.caller.investments.getHoldingsOverview(),
        ).rejects.toThrow();
        await expect(
          other.caller.investments.listPerformanceSuggestions({ year: 2026 }),
        ).rejects.toThrow();
      } finally {
        other.cleanup();
      }
    }
    const allowed = await createTestCaller(
      createViewerSessionWithPermissions(["portfolio"]),
    );
    try {
      await expect(
        allowed.caller.investments.computeAccountInsights(),
      ).resolves.toEqual([]);
    } finally {
      allowed.cleanup();
    }
  });
});
