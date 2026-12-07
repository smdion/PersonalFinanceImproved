/**
 * SimpleFIN timestamps become the household's local day at ingest, in every zone, DST included,
 * and the void window holds rows stored on either kind of day. All accounts and rows are invented.
 */
import "../helpers/setup-mocks";
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDbContext } from "../helpers/db-harness";
import { ingestInvestmentData } from "@/server/services/sync/simplefin/ingest";
import { loadBalanceHistory } from "@/server/data/investments";
import type { SimplefinAccount } from "@/lib/simplefin/client";

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const zone = process.env.TZ;

describe("SimpleFIN dates on the household's day", () => {
  let ctx: TestDbContext;
  let perfId: number;
  let n = 0;

  beforeAll(async () => {
    ctx = await createTestDb();
    perfId = ctx.db
      .insert(ctx.schema.performanceAccounts)
      .values({
        institution: "Example Brokerage",
        accountType: "ira",
        accountLabel: "Example IRA",
        ownershipType: "individual",
        parentCategory: "Retirement",
      })
      .returning()
      .get().id;
  });

  afterEach(() => {
    process.env.TZ = zone;
  });
  afterAll(() => ctx.cleanup());

  /** A linked feed of its own, so one case's rows never sit in another's window. */
  const newFeed = (externalAccountId: string) =>
    ctx.db
      .insert(ctx.schema.simplefinAccounts)
      .values({
        externalAccountId,
        orgName: "Example Brokerage",
        accountName: externalAccountId,
        lastBalance: "0",
        linkedPerformanceAccountId: perfId,
      })
      .returning()
      .get().id;

  const ingest = (
    feed: { id: number; external: string },
    transactions: SimplefinAccount["transactions"],
    windowStart: Date,
  ) =>
    ingestInvestmentData(ctx.rawDb, {
      accounts: [
        {
          id: feed.external,
          name: "Example Account",
          balance: 10_000,
          orgName: "Example Brokerage",
          balanceDate: null,
          holdings: [],
          transactions,
        },
      ],
      registry: new Map([
        [feed.external, { id: feed.id, linkedPerformanceAccountId: perfId }],
      ]),
      windowStart,
      accountIdsWithErrors: new Set(),
      accountIdsWithUntrustedBalance: new Set(),
      now: new Date(),
    });

  const stored = (feedId: number) =>
    ctx.db
      .select()
      .from(ctx.schema.investmentTransactions)
      .where(eq(ctx.schema.investmentTransactions.simplefinAccountId, feedId))
      .get();

  it.each([
    ["America/Chicago", "2026-11-10T23:30:00Z", "2026-11-10"],
    ["America/Chicago", "2026-11-11T00:30:00Z", "2026-11-10"],
    ["Asia/Tokyo", "2026-11-10T23:30:00Z", "2026-11-11"],
    ["Asia/Tokyo", "2026-11-11T00:30:00Z", "2026-11-11"],
    // The last evening before DST starts, and the first hour after it.
    ["America/Chicago", "2026-03-08T05:30:00Z", "2026-03-07"],
    ["America/Chicago", "2026-03-09T05:30:00Z", "2026-03-09"],
  ])("in %s, a transaction posted at %s is on %s", async (tz, iso, day) => {
    process.env.TZ = tz;
    const external = `sf-t${++n}`;
    const feed = { id: newFeed(external), external };
    await ingest(
      feed,
      [
        {
          id: "t",
          posted: at(iso),
          transactedAt: at(iso),
          amount: 100,
          description: "CONTRIBUTION",
          pending: false,
        },
      ],
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(stored(feed.id)).toMatchObject({ posted: day, transacted: day });
  });

  it.each([
    ["its posted day", "2026-11-11"],
    ["only its transacted day", "2026-11-10"],
  ])(
    "a re-sync re-dates a row stored on UTC days when %s differs",
    async (_, storedPosted) => {
      process.env.TZ = "America/Chicago";
      const external = `sf-r${++n}`;
      const feed = { id: newFeed(external), external };
      ctx.db
        .insert(ctx.schema.investmentTransactions)
        .values({
          simplefinAccountId: feed.id,
          externalId: "r",
          posted: storedPosted,
          transacted: "2026-11-11",
          amount: "100.00",
          description: "CONTRIBUTION",
        })
        .run();
      const iso = "2026-11-11T00:30:00Z";
      await ingest(
        feed,
        [
          {
            id: "r",
            posted: at(iso),
            transactedAt: at(iso),
            amount: 100,
            description: "CONTRIBUTION",
            pending: false,
          },
        ],
        new Date("2026-01-01T00:00:00Z"),
      );
      expect(stored(feed.id)).toMatchObject({
        posted: "2026-11-10",
        transacted: "2026-11-10",
      });
    },
  );

  it.each([
    // East of UTC: a row from just before the window falls on the window start's local day.
    ["Asia/Tokyo", "2026-11-01T20:00:00Z", "2026-11-02"],
    // West of UTC: a row stored on its UTC day falls after the window start's local day.
    ["America/Chicago", "2026-11-01T03:00:00Z", "2026-11-01"],
    // A row written on Tokyo's day, read after the household zone moved west of UTC.
    ["America/Chicago", "2026-11-01T20:00:00Z", "2026-11-02"],
  ])(
    "in %s, a window starting at %s keeps a stored row dated %s from before it",
    async (tz, start, posted) => {
      process.env.TZ = tz;
      const external = `sf-w${++n}`;
      const feed = { id: newFeed(external), external };
      ctx.db
        .insert(ctx.schema.investmentTransactions)
        .values({
          simplefinAccountId: feed.id,
          externalId: "w",
          posted,
          amount: "50.00",
          description: "CONTRIBUTION",
        })
        .run();
      await ingest(feed, [], new Date(start));
      expect(stored(feed.id)?.voidedAt).toBeNull();
    },
  );

  it("reads a stored balance report on the household's day", async () => {
    process.env.TZ = "America/Chicago";
    const feedId = newFeed("sf-balance");
    ctx.db
      .insert(ctx.schema.simplefinAccountBalances)
      .values({
        simplefinAccountId: feedId,
        balanceDate: new Date("2026-11-11T00:30:00Z"),
        balance: "10000.00",
      })
      .run();
    const history = await loadBalanceHistory(ctx.rawDb);
    expect(history.get(feedId)).toEqual([
      { day: "2026-11-10", balance: 10_000 },
    ]);
  });
});
