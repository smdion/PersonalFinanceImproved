/* eslint-disable no-restricted-syntax -- as unknown as casts required for Drizzle ORM test type coercion */
/**
 * Sync mappings router integration tests.
 *
 * Tests account mapping CRUD, createAssetAndMap, pullAssetsFromApi,
 * pushPortfolioToApi, and migrateAccountMappingsToIds.
 */
import "./setup-mocks";
import {
  vi,
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from "vitest";
import {
  createTestCallerFor,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import { eq } from "drizzle-orm";
import { syncRouter } from "@/server/routers/sync";

const createTestCaller = createTestCallerFor({
  sync: syncRouter,
});

// Keep references to mocks so we can adjust per test
const mockGetActiveBudgetApi = vi.fn().mockResolvedValue("none");
const mockGetClientForService = vi.fn().mockResolvedValue(null);
const mockGetApiConnection = vi.fn().mockResolvedValue(null);
const mockCacheGet = vi.fn().mockResolvedValue(null);

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: (...args: unknown[]) => mockGetActiveBudgetApi(...args),
  getBudgetAPIClient: vi.fn().mockResolvedValue(null),
  getClientForService: (...args: unknown[]) => mockGetClientForService(...args),
  getApiConnection: (...args: unknown[]) => mockGetApiConnection(...args),
  cacheGet: (...args: unknown[]) => mockCacheGet(...args),
}));

// ── Basic CRUD ───────────────────────────────────────────────────────

describe("sync mappings — basic operations", () => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetActiveBudgetApi.mockResolvedValue("none");
    mockGetClientForService.mockResolvedValue(null);
    mockGetApiConnection.mockResolvedValue(null);
    mockCacheGet.mockResolvedValue(null);
  });

  describe("updateAccountMappings", () => {
    it("mapping a home's value chooses it once; after that the choice stands", async () => {
      const loan = db
        .insert(schema.mortgageLoans)
        .values({
          name: "Home",
          isActive: true,
          principalAndInterest: "1000",
          interestRate: "0.03",
          termYears: 30,
          originalLoanAmount: "200000",
          firstPaymentDate: "2020-01-01",
          propertyValuePurchase: "250000",
        })
        .returning()
        .get();
      const mappings = [
        {
          localId: `mortgage:${loan.id}:propertyValue`,
          localName: "Home value",
          remoteAccountId: "r-home",
          syncDirection: "pull" as const,
          loanId: loan.id,
          loanMapType: "propertyValue" as const,
        },
      ];
      const choice = () =>
        db
          .select()
          .from(schema.mortgageLoans)
          .where(eq(schema.mortgageLoans.id, loan.id))
          .get()!.usePurchaseOrEstimated;
      await caller.sync.updateAccountMappings({ service: "ynab", mappings });
      expect(choice()).toBe("estimated");

      db.update(schema.mortgageLoans)
        .set({ usePurchaseOrEstimated: "purchase" })
        .where(eq(schema.mortgageLoans.id, loan.id))
        .run();
      mockGetApiConnection.mockResolvedValue({ accountMappings: mappings });
      await caller.sync.updateAccountMappings({ service: "ynab", mappings });
      expect(choice()).toBe("purchase");
    });

    it("succeeds with empty mappings array", async () => {
      const result = await caller.sync.updateAccountMappings({
        service: "ynab",
        mappings: [],
      });
      expect(result).toEqual({ ok: true, notes: [] });
    });

    it("refuses a mapping that names no Ledgr account by id (a name alone)", async () => {
      await expect(
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: [
            {
              localName: "Invented boat",
              remoteAccountId: "remote-boat",
              syncDirection: "pull",
            },
          ],
        }),
      ).rejects.toThrow(
        "Invented boat names no Ledgr account — pick one for it",
      );
    });

    it("refuses a budget account pulled into two places (it would count twice)", async () => {
      await expect(
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: [
            {
              localId: "creditCard",
              localName: "Credit Card",
              remoteAccountId: "remote-card",
              syncDirection: "pull",
            },
            {
              localId: "debt:1",
              localName: "Card loan",
              remoteAccountId: "remote-card",
              syncDirection: "pull",
            },
          ],
        }),
      ).rejects.toThrow(
        /pulled into Credit Card and Card loan — keep one pull mapping/,
      );
    });

    it("refuses a Ledgr row pulled from two budget accounts (the last sync would win)", async () => {
      await expect(
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: [
            {
              localId: "debt:1",
              localName: "Card loan",
              remoteAccountId: "remote-a",
              syncDirection: "pull",
            },
            {
              localId: "debt:1",
              localName: "Card loan",
              remoteAccountId: "remote-b",
              syncDirection: "both",
            },
          ],
        }),
      ).rejects.toThrow(
        /Card loan is pulled from more than one budget account/,
      );
    });

    it("refuses a pull on a portfolio account, naming it by its localName", async () => {
      for (const syncDirection of ["pull", "both"] as const) {
        await expect(
          caller.sync.updateAccountMappings({
            service: "ynab",
            mappings: [
              {
                localId: "performance:3",
                localName: "Roth IRA",
                remoteAccountId: "remote-roth",
                syncDirection,
              },
            ],
          }),
        ).rejects.toThrow(/Roth IRA can only be synced push/);
      }
    });

    it("refuses a push on a debt, and accepts a push on a portfolio account", async () => {
      await expect(
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: [
            {
              localId: "debt:1",
              localName: "Card loan",
              remoteAccountId: "remote-a",
              syncDirection: "push",
            },
          ],
        }),
      ).rejects.toThrow(/Card loan can only be synced pull/);
      await expect(
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: [
            {
              localId: "performance:3",
              localName: "Roth IRA",
              remoteAccountId: "remote-roth",
              syncDirection: "push",
            },
          ],
        }),
      ).resolves.toEqual({ ok: true, notes: [] });
    });

    it("persists mappings to the connection row", async () => {
      // Seed a connection row
      db.insert(schema.apiConnections)
        .values({ service: "ynab", config: { apiKey: "test" } })
        .run();

      const mappings = [
        {
          localId: "asset:10",
          localName: "Savings Bond",
          remoteAccountId: "remote-acct-1",
          syncDirection: "pull" as const,
          assetId: 10,
        },
        {
          localId: "performance:3",
          localName: "Investment",
          remoteAccountId: "remote-acct-2",
          syncDirection: "push" as const,
        },
      ];

      const result = await caller.sync.updateAccountMappings({
        service: "ynab",
        mappings,
      });
      expect(result).toEqual({ ok: true, notes: [] });

      // Verify DB
      const rows = db.select().from(schema.apiConnections).all();
      const ynab = rows.find((r) => r.service === "ynab");
      expect(ynab?.accountMappings).toHaveLength(2);
      expect(ynab?.accountMappings![0]!.localName).toBe("Savings Bond");
    });

    it("replaces existing mappings entirely", async () => {
      // Update to single mapping
      await caller.sync.updateAccountMappings({
        service: "ynab",
        mappings: [
          {
            localId: "asset:12",
            localName: "Only One",
            remoteAccountId: "r-1",
            syncDirection: "both",
          },
        ],
      });

      const rows = db.select().from(schema.apiConnections).all();
      const ynab = rows.find((r) => r.service === "ynab");
      expect(ynab?.accountMappings).toHaveLength(1);
      expect(ynab?.accountMappings![0]!.localName).toBe("Only One");
    });

    describe("a stored mapping this version can't read (a newer version's backup)", () => {
      // The browser sends the whole list back on every edit. Refusal happens
      // only at entry: an entry sent back as stored is kept and named; only
      // an entry being changed is refused.
      const car = {
        localId: "asset:40",
        localName: "Car",
        remoteAccountId: "r-car",
        syncDirection: "pull" as const,
        assetId: 40,
      };
      const boat = {
        localId: "asset:41",
        localName: "Boat",
        remoteAccountId: "r-boat",
        syncDirection: "mirror",
        assetId: 41,
      };
      const equity = {
        localId: "mortgage:7:equity",
        localName: "Home equity",
        remoteAccountId: "r-equity",
        syncDirection: "pull",
        loanId: 7,
        loanMapType: "equity",
      };
      const stored = [car, boat, equity];
      const storedRow = () =>
        db
          .select()
          .from(schema.apiConnections)
          .all()
          .find((r) => r.service === "ynab")?.accountMappings;
      const send = (mappings: unknown[]) =>
        caller.sync.updateAccountMappings({
          service: "ynab",
          mappings: mappings as never,
        });

      beforeEach(() => {
        db.update(schema.apiConnections)
          .set({ accountMappings: stored as never })
          .where(eq(schema.apiConnections.service, "ynab"))
          .run();
        mockGetApiConnection.mockResolvedValue({ accountMappings: stored });
      });

      it("an edit to another mapping keeps each one as stored and names it", async () => {
        // Sent back with its keys in another order, as the browser may.
        const { localName, ...rest } = boat;
        const result = await send([
          { ...car, syncDirection: "both" },
          { ...rest, localName },
          equity,
        ]);
        expect(storedRow()).toEqual([
          { ...car, syncDirection: "both" },
          boat,
          equity,
        ]);
        expect(result.notes).toEqual([
          "Boat is kept as stored: this version of Ledgr can't read its sync setting",
          "Home equity is kept as stored: this version of Ledgr can't read its sync setting",
        ]);
      });

      it("refuses a change to one, and leaves the stored list as it was", async () => {
        await expect(
          send([car, { ...boat, remoteAccountId: "r-other" }, equity]),
        ).rejects.toThrow(
          "Boat has a sync setting this version of Ledgr can't read — update Ledgr to change it",
        );
        expect(storedRow()).toEqual(stored);
      });

      it("refuses a broken entry with its issue, never as a newer version's", async () => {
        const nameless = { localId: car.localId, remoteAccountId: "r-car" };
        await expect(send([nameless, boat, equity])).rejects.toThrow(
          /expected string, received undefined/,
        );
        expect(storedRow()).toEqual(stored);
      });

      it("removing one is the user's edit: the rest are saved", async () => {
        const result = await send([car, equity]);
        expect(storedRow()).toEqual([car, equity]);
        expect(result.notes).toHaveLength(1);
      });
    });

    describe("a key a newer version added to a mapping this version reads", () => {
      const car = {
        localId: "asset:40",
        localName: "Car",
        remoteAccountId: "r-car",
        syncDirection: "pull" as const,
        assetId: 40,
      };
      const truck = {
        localId: "asset:42",
        localName: "Truck",
        remoteAccountId: "r-truck",
        syncDirection: "pull" as const,
        assetId: 42,
        roundTo: { cents: 100 },
      };
      const storedRow = () =>
        db
          .select()
          .from(schema.apiConnections)
          .all()
          .find((r) => r.service === "ynab")?.accountMappings;
      const send = (mappings: unknown[]) =>
        caller.sync.updateAccountMappings({ service: "ynab", mappings });

      beforeEach(() => {
        db.update(schema.apiConnections)
          .set({ accountMappings: [car, truck] as never })
          .where(eq(schema.apiConnections.service, "ynab"))
          .run();
        mockGetApiConnection.mockResolvedValue({
          accountMappings: [car, truck],
        });
      });

      it("an edit to another mapping keeps it, and names nothing", async () => {
        const result = await send([{ ...car, syncDirection: "both" }, truck]);
        expect(storedRow()).toEqual([{ ...car, syncDirection: "both" }, truck]);
        expect(result.notes).toEqual([]);
      });

      it("an edit to its own mapping keeps it", async () => {
        await send([car, { ...truck, syncDirection: "both" }]);
        expect(storedRow()).toEqual([car, { ...truck, syncDirection: "both" }]);
      });

      it("a broken entry is still refused with its issue", async () => {
        const { localName: _, ...nameless } = truck;
        await expect(send([car, nameless])).rejects.toThrow(
          /expected string, received undefined/,
        );
        expect(storedRow()).toEqual([car, truck]);
      });
    });
  });
});

// ── createAssetAndMap ────────────────────────────────────────────────

describe("sync mappings — createAssetAndMap", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    // Seed a ynab connection
    db.insert(schema.apiConnections)
      .values({ service: "ynab", config: { apiKey: "test" } })
      .run();

    // Make getApiConnection read from real DB
    mockGetApiConnection.mockImplementation(
      async (_db: unknown, service: string) => {
        const rows = db.select().from(schema.apiConnections).all();
        const row = rows.find((r) => r.service === service);
        if (!row) return null;
        return row as unknown;
      },
    );
  });

  afterAll(() => cleanup());

  it("creates an asset item and adds a mapping", async () => {
    const result = await caller.sync.createAssetAndMap({
      service: "ynab",
      assetName: "New Vehicle",
      balance: 25000,
      remoteAccountId: "ynab-track-1",
      syncDirection: "pull",
    });
    expect(result).toEqual({ ok: true });

    // Verify asset was created
    const assets = db.select().from(schema.otherAssetItems).all();
    const vehicle = assets.find((a) => a.name === "New Vehicle");
    expect(vehicle).toBeDefined();
    expect(vehicle!.value).toBe("25000");
    expect(vehicle!.year).toBe(new Date().getFullYear());

    // Verify mapping was added
    const conns = db.select().from(schema.apiConnections).all();
    const ynab = conns.find((r) => r.service === "ynab");
    const mapping = ynab?.accountMappings?.find(
      (m) => m.localName === "New Vehicle",
    );
    expect(mapping).toBeDefined();
    expect(mapping!.remoteAccountId).toBe("ynab-track-1");
    expect(mapping!.syncDirection).toBe("pull");
    expect(mapping!.assetId).toBe(vehicle!.id);
  });

  /** This year's asset rows with one name. */
  const assetsNamed = (name: string) =>
    db
      .select()
      .from(schema.otherAssetItems)
      .all()
      .filter((a) => a.name === name && a.year === new Date().getFullYear());

  /** The stored mappings on one remote account. */
  const mappedTo = (remoteAccountId: string) =>
    db
      .select()
      .from(schema.apiConnections)
      .all()
      .find((r) => r.service === "ynab")
      ?.accountMappings?.filter((m) => m.remoteAccountId === remoteAccountId);

  it("upserts asset if name+year already exists", async () => {
    db.insert(schema.otherAssetItems)
      .values({
        name: "Unmapped Shed",
        year: new Date().getFullYear(),
        value: "20000",
      })
      .run();
    const result = await caller.sync.createAssetAndMap({
      service: "ynab",
      assetName: "Unmapped Shed",
      balance: 23000, // Updated balance
      remoteAccountId: "ynab-track-shed",
      syncDirection: "pull",
    });
    expect(result).toEqual({ ok: true });

    // Should have same name/year but updated value
    const assets = assetsNamed("Unmapped Shed");
    expect(assets).toHaveLength(1);
    expect(assets[0]!.value).toBe("23000");
  });

  it("an existing name pulled from a second account is refused: the upsert hits the same asset", async () => {
    await expect(
      caller.sync.createAssetAndMap({
        service: "ynab",
        assetName: "New Vehicle",
        balance: 23000,
        remoteAccountId: "ynab-track-2",
        syncDirection: "both",
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "New Vehicle is pulled from more than one budget account — keep one pull mapping for it",
    });
    expect(assetsNamed("New Vehicle").map((a) => a.value)).toEqual(["25000"]);
    expect(mappedTo("ynab-track-2")).toEqual([]);
  });

  it("a second click on one account refuses the second pull, keeping one mapping and the first balance", async () => {
    const click = (balance: number) =>
      caller.sync.createAssetAndMap({
        service: "ynab",
        assetName: "Clicked Twice",
        balance,
        remoteAccountId: "ynab-track-twice",
        syncDirection: "pull",
      });
    await click(5000);
    await expect(click(5100)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "One budget account is pulled into Clicked Twice twice — keep one pull mapping for it",
    });
    expect(mappedTo("ynab-track-twice")).toHaveLength(1);
    const asset = db
      .select()
      .from(schema.otherAssetItems)
      .all()
      .find((a) => a.name === "Clicked Twice");
    expect(asset?.value).toBe("5000");
  });

  it("an account already pulled into one asset refuses a new asset, and creates none", async () => {
    const create = (assetName: string) =>
      caller.sync.createAssetAndMap({
        service: "ynab",
        assetName,
        balance: 700,
        remoteAccountId: "ynab-track-two-places",
        syncDirection: "pull",
      });
    await create("First Trailer");
    await expect(create("Second Trailer")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "One budget account is pulled into First Trailer and Second Trailer — keep one pull mapping for it",
    });
    expect(mappedTo("ynab-track-two-places")).toHaveLength(1);
    const names = db
      .select()
      .from(schema.otherAssetItems)
      .all()
      .map((a) => a.name);
    expect(names).not.toContain("Second Trailer");
  });

  it("refuses with no connection to map in, and creates no asset", async () => {
    await expect(
      caller.sync.createAssetAndMap({
        service: "actual",
        assetName: "Unmapped Boat",
        balance: 1000,
        remoteAccountId: "actual-track-1",
        syncDirection: "pull",
      }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message:
        "No Actual Budget connection is set up. Save its credentials in Settings → Integrations first.",
    });
    const assets = db.select().from(schema.otherAssetItems).all();
    expect(assets.map((a) => a.name)).not.toContain("Unmapped Boat");
  });

  it("a refusal caused only by the saved mappings says the saved mappings are the cause", async () => {
    db.insert(schema.apiConnections)
      .values({
        service: "actual",
        config: { serverUrl: "http://actual.test" },
        accountMappings: [
          {
            localId: "asset:9001",
            localName: "Old Camper",
            remoteAccountId: "actual-shared",
            syncDirection: "pull",
            assetId: 9001,
          },
          {
            localId: "asset:9002",
            localName: "Old Trailer",
            remoteAccountId: "actual-shared",
            syncDirection: "pull",
            assetId: 9002,
          },
          {
            localId: "asset:9003",
            localName: "Old Boat",
            remoteAccountId: "actual-boat",
            syncDirection: "pull",
            assetId: 9003,
          },
        ],
      })
      .run();
    await expect(
      caller.sync.createAssetAndMap({
        service: "actual",
        assetName: "Fresh Kayak",
        balance: 300,
        remoteAccountId: "actual-kayak",
        syncDirection: "pull",
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "Your saved mappings already break a save rule, so no asset is created: One budget account is pulled into Old Camper and Old Trailer — keep one pull mapping for it. Fix them under Tracking Account Mappings first.",
    });
    // An issue the new mapping adds keeps the save's own wording.
    await expect(
      caller.sync.createAssetAndMap({
        service: "actual",
        assetName: "Fresh Canoe",
        balance: 400,
        remoteAccountId: "actual-boat",
        syncDirection: "pull",
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "One budget account is pulled into Old Camper and Old Trailer — keep one pull mapping for it; One budget account is pulled into Old Boat and Fresh Canoe — keep one pull mapping for it",
    });
    // Joining the account the saved mappings already pull twice is the new
    // mapping's issue too.
    await expect(
      caller.sync.createAssetAndMap({
        service: "actual",
        assetName: "Fresh Raft",
        balance: 500,
        remoteAccountId: "actual-shared",
        syncDirection: "pull",
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "One budget account is pulled into Old Camper, Old Trailer and Fresh Raft — keep one pull mapping for it",
    });
    const names = db
      .select()
      .from(schema.otherAssetItems)
      .all()
      .map((a) => a.name);
    expect(names).not.toContain("Fresh Kayak");
    expect(names).not.toContain("Fresh Canoe");
    expect(names).not.toContain("Fresh Raft");
  });
});

// ── pushPortfolioToApi ───────────────────────────────────────────────

// ── resyncPortfolioPush ─────────────────────────────────────────────────────

describe("sync mappings — resyncPortfolioPush", () => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetActiveBudgetApi.mockResolvedValue("none");
    mockGetClientForService.mockResolvedValue(null);
    mockGetApiConnection.mockResolvedValue(null);
  });

  it("blocks non-latest snapshot resync without confirmNonLatest", async () => {
    const perfId = seedPerformanceAccount(db, { accountLabel: "Resync Old" });
    const olderSnap = seedSnapshot(db, "2026-01-01", [
      { performanceAccountId: perfId, amount: "1000" },
    ]);
    seedSnapshot(db, "2026-02-01", [
      { performanceAccountId: perfId, amount: "1100" },
    ]);

    mockGetActiveBudgetApi.mockResolvedValue("ynab");
    mockGetClientForService.mockResolvedValue({
      createTransaction: vi.fn(),
      getAccountTransactions: vi.fn(),
      getAccountBalance: vi.fn(),
      deleteTransaction: vi.fn(),
    });
    mockGetApiConnection.mockResolvedValue({
      accountMappings: [
        {
          localId: `performance:${perfId}`,
          localName: "Resync Old",
          remoteAccountId: "ynab-old",
          syncDirection: "push",
          performanceAccountId: perfId,
        },
      ],
    });

    await expect(
      caller.sync.resyncPortfolioPush({ snapshotId: olderSnap }),
    ).rejects.toThrow(/non-latest snapshot causes historical drift/);
  });

  it("deletes prior tagged transactions and posts fresh ones in resync mode", async () => {
    const perfId = seedPerformanceAccount(db, {
      accountLabel: "Resync Latest",
    });
    const snapId = seedSnapshot(db, "2026-04-01", [
      { performanceAccountId: perfId, amount: "10000" },
    ]);

    const mockCreateTransaction = vi.fn().mockResolvedValue("tx-fresh");
    const mockDeleteTransaction = vi.fn().mockResolvedValue(undefined);
    const mockGetAccountTransactions = vi.fn().mockResolvedValue([
      {
        id: "old-tagged-tx",
        accountId: "ynab-resync",
        accountName: "Resync Track",
        date: "2026-04-01",
        amount: 500,
        payeeName: "Portfolio Sync",
        categoryId: null,
        categoryName: null,
        memo: `Ledgr snapshot:${snapId} - Resync Latest`,
        cleared: true,
        approved: true,
        deleted: false,
      },
    ]);

    mockGetActiveBudgetApi.mockResolvedValue("ynab");
    mockGetClientForService.mockResolvedValue({
      createTransaction: mockCreateTransaction,
      getAccountTransactions: mockGetAccountTransactions,
      getAccountBalance: vi.fn().mockResolvedValue(9500),
      deleteTransaction: mockDeleteTransaction,
    });
    mockGetApiConnection.mockResolvedValue({
      accountMappings: [
        {
          localId: `performance:${perfId}`,
          localName: "Resync Latest",
          remoteAccountId: "ynab-resync",
          syncDirection: "push",
          performanceAccountId: perfId,
        },
      ],
    });

    const result = await caller.sync.resyncPortfolioPush({
      snapshotId: snapId,
    });
    expect(mockDeleteTransaction).toHaveBeenCalledWith("old-tagged-tx");
    expect(result.cleaned).toBe(1);
    expect(result.posted).toBe(1);
    // After cleanup, the live balance is 9500. Snapshot is 10000.
    // Diff = 500.
    expect(mockCreateTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "ynab-resync", amount: 500 }),
    );
  });

  it("aborts before posting when cleanup delete fails partway", async () => {
    const perfId = seedPerformanceAccount(db, {
      accountLabel: "Resync Cleanup Fail",
    });
    const snapId = seedSnapshot(db, "2026-04-05", [
      { performanceAccountId: perfId, amount: "5000" },
    ]);

    const mockCreateTransaction = vi.fn();
    const mockDeleteTransaction = vi
      .fn()
      .mockRejectedValueOnce(new Error("YNAB 403"));
    mockGetActiveBudgetApi.mockResolvedValue("ynab");
    mockGetClientForService.mockResolvedValue({
      createTransaction: mockCreateTransaction,
      getAccountTransactions: vi.fn().mockResolvedValue([
        {
          id: "stuck-tx",
          accountId: "ynab-stuck",
          accountName: "Stuck Track",
          date: "2026-04-05",
          amount: 100,
          payeeName: "Portfolio Sync",
          categoryId: null,
          categoryName: null,
          memo: `Ledgr snapshot:${snapId}`,
          cleared: true,
          approved: true,
          deleted: false,
        },
      ]),
      getAccountBalance: vi.fn(),
      deleteTransaction: mockDeleteTransaction,
    });
    mockGetApiConnection.mockResolvedValue({
      accountMappings: [
        {
          localId: `performance:${perfId}`,
          localName: "Stuck",
          remoteAccountId: "ynab-stuck",
          syncDirection: "push",
          performanceAccountId: perfId,
        },
      ],
    });

    await expect(
      caller.sync.resyncPortfolioPush({ snapshotId: snapId }),
    ).rejects.toThrow(/Resync cleanup partially failed/);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
  });

  it("returns no-op when no mappings configured", async () => {
    const perfId = seedPerformanceAccount(db, { accountLabel: "No Map" });
    const snapId = seedSnapshot(db, "2026-04-09", [
      { performanceAccountId: perfId, amount: "1" },
    ]);
    mockGetActiveBudgetApi.mockResolvedValue("ynab");
    mockGetClientForService.mockResolvedValue({
      createTransaction: vi.fn(),
      getAccountTransactions: vi.fn(),
      getAccountBalance: vi.fn(),
      deleteTransaction: vi.fn(),
    });
    mockGetApiConnection.mockResolvedValue({ accountMappings: [] });
    const result = await caller.sync.resyncPortfolioPush({
      snapshotId: snapId,
    });
    expect(result.posted).toBe(0);
    expect(result.cleaned).toBe(0);
  });

  it("throws PRECONDITION_FAILED when no API active", async () => {
    await expect(
      caller.sync.resyncPortfolioPush({ snapshotId: 1 }),
    ).rejects.toThrow(
      "No budget app is chosen for sync. Choose one in Settings → Integrations.",
    );
  });
});

// ── pullPortfolioFromApi ───────────────────────────────────────────────

// ── pullAssetsFromApi ────────────────────────────────────────────────

// ── migrateAccountMappingsToIds ──────────────────────────────────────
