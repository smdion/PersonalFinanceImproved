/**
 * A feed out longer than SimpleFIN's window: the sync's warning names it and
 * the days SimpleFIN can't send, and points to the fills they affect.
 */
import "../helpers/setup-mocks";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { createTestDb, type TestDbContext } from "../helpers/db-harness";

vi.mock("@/lib/simplefin/client", () => ({
  getAccounts: vi.fn(),
  isSimplefinReplayMode: () => true, // quota ledger out of the way
}));

const TEST_ENCRYPTION_KEY = randomBytes(32).toString("base64");
let originalKey: string | undefined;

import { getAccounts } from "@/lib/simplefin/client";
import {
  runSimplefinSync,
  saveSimplefinConnection,
} from "@/server/services/sync/simplefin/sync";

const mockGetAccounts = vi.mocked(getAccounts);
const SYNCED_AT = "2026-01-10T12:00:00.000Z";
const ACCOUNTS: [string, string, boolean][] = [
  ["acct-1", "Example Brokerage", true],
  ["acct-2", "Example IRA", true],
  ["acct-3", "Example Checking", false],
];

const account = (id: string, name: string) => ({
  id,
  name,
  balance: 100,
  orgName: "Example Bank",
  balanceDate: null,
  holdings: null,
  transactions: [],
});

const warning = (name: string) =>
  `Example Bank ${name}: SimpleFIN can't send its transactions from Jan 5, 2026 through Jan 22, 2026. Check this account's next Performance and Roth basis fills: their suggestions leave out those days' money.`;

describe("the warning for days SimpleFIN can't send", () => {
  let ctx: TestDbContext;
  beforeEach(async () => {
    originalKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    ctx = await createTestDb();
    await saveSimplefinConnection(ctx.rawDb, "https://u:p@bridge.example");
    // The last sync every feed answered was 101 days ago.
    await ctx.rawDb
      .insert(ctx.appSchema.appSettings)
      .values({ key: "simplefin_investments_synced_at", value: SYNCED_AT });
    // The first two are linked to a tracked account: their transactions
    // feed fills. The checking account isn't.
    for (const [id, name, linked] of ACCOUNTS) {
      const [perf] = linked
        ? await ctx.rawDb
            .insert(ctx.appSchema.performanceAccounts)
            .values({
              institution: "Example Bank",
              accountType: "brokerage",
              accountLabel: name,
              ownershipType: "individual",
              parentCategory: "Portfolio",
            })
            .returning()
        : [];
      await ctx.rawDb.insert(ctx.appSchema.simplefinAccounts).values({
        externalAccountId: id,
        orgName: "Example Bank",
        accountName: name,
        lastBalance: "100",
        linkedPerformanceAccountId: perf?.id ?? null,
      });
    }
  });
  afterEach(() => {
    ctx.cleanup();
    if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalKey;
  });

  const answer = (accountIdsWithErrors: string[], ids: string[]) => ({
    accounts: ACCOUNTS.filter(([id]) => ids.includes(id)).map(([id, name]) =>
      account(id, name),
    ),
    providerErrors: [],
    accountIdsWithErrors,
    accountIdsWithUntrustedBalance: [],
    errorScope: [],
  });
  const ALL = ACCOUNTS.map(([id]) => id);

  it("names a feed SimpleFIN reported an error for, and only it", async () => {
    mockGetAccounts.mockResolvedValueOnce(answer(["acct-2", "acct-3"], ALL));
    const r = await runSimplefinSync(
      ctx.rawDb,
      new Date("2026-04-21T12:00:00Z"),
    );
    expect(r.providerErrors).toContain(warning("Example IRA"));
    expect(r.providerErrors).not.toContain(warning("Example Brokerage"));
    // No fill reads the checking account's transactions.
    expect(r.providerErrors).not.toContain(warning("Example Checking"));
  });

  it("names a feed missing from the answer", async () => {
    mockGetAccounts.mockResolvedValueOnce(answer([], ["acct-1", "acct-3"]));
    const r = await runSimplefinSync(
      ctx.rawDb,
      new Date("2026-04-21T12:00:00Z"),
    );
    expect(r.providerErrors).toContain(warning("Example IRA"));
  });

  it("with no feed out, says the days no sync stored in time", async () => {
    mockGetAccounts.mockResolvedValueOnce(answer([], ALL));
    const r = await runSimplefinSync(
      ctx.rawDb,
      new Date("2026-04-21T12:00:00Z"),
    );
    expect(r.providerErrors).toContain(
      "SimpleFIN can't send transactions from Jan 5, 2026 through Jan 22, 2026: no sync stored them before they left its window. Check the next Performance and Roth basis fills: their suggestions leave out those days' money.",
    );
  });

  it("says nothing while the window still reaches the last complete sync", async () => {
    mockGetAccounts.mockResolvedValueOnce(answer(["acct-2"], ALL));
    const r = await runSimplefinSync(
      ctx.rawDb,
      new Date("2026-03-01T12:00:00Z"),
    );
    expect(
      r.providerErrors.some((e) => e.includes("can't send its transactions")),
    ).toBe(false);
  });
});
