/**
 * runSimplefinSync through the real client (fetch stubbed) when SimpleFIN
 * answers with an account report older than the one stored. Each account's
 * `balance-date` is the time its balance became what it is
 * (https://www.simplefin.org/protocol.html), so a report dated before the
 * stored one is stale. No real answer was captured: the answers are built
 * from the protocol with the protocol fixture.
 */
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
import {
  runSimplefinSync,
  saveSimplefinConnection,
} from "@/server/services/sync/simplefin/sync";
import {
  sfAccount,
  sfAccountSet,
  sfTransaction,
} from "../fixtures/simplefin-protocol";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
const respond = (body: unknown) =>
  mockFetch.mockReturnValueOnce(
    Promise.resolve({
      ok: true,
      status: 200,
      statusText: "OK",
      text: () => Promise.resolve(JSON.stringify(body)),
    }),
  );

const TEST_ENCRYPTION_KEY = randomBytes(32).toString("base64");
let originalKey: string | undefined;
let ctx: TestDbContext;

beforeAll(async () => {
  originalKey = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
  ctx = await createTestDb();
  await saveSimplefinConnection(ctx.rawDb, "https://u:p@bridge.simplefin.org");
});
afterAll(() => {
  ctx.cleanup();
  if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = originalKey;
});
beforeEach(() => mockFetch.mockReset());

const DAY = 86_400;
const REPORTED = 1778000000;

const report = (balance: string, balanceDate: number, name = "Checking") =>
  sfAccountSet({
    accounts: [
      sfAccount({
        id: "A",
        name,
        balance,
        "balance-date": balanceDate,
        holdings: undefined,
        transactions: [],
      }),
    ],
  });

const copy = (balance: string, balanceDate: number) =>
  sfAccount({
    id: "A",
    name: "Checking",
    balance,
    "balance-date": balanceDate,
    holdings: undefined,
    transactions: [],
  });

const stored = () =>
  ctx.db
    .select()
    .from(ctx.schema.simplefinAccounts)
    .all()
    .find((r) => r.externalAccountId === "A")!;

describe("runSimplefinSync with a report older than the stored one", () => {
  it("keeps the stored balance and its date; the names and last seen time refresh", async () => {
    respond(report("500.00", REPORTED));
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 2));

    respond(report("400.00", REPORTED - DAY, "Everyday Checking"));
    const result = await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 3));

    const row = stored();
    expect(Number(row.lastBalance)).toBe(500);
    expect(row.lastBalanceDate).toEqual(new Date(REPORTED * 1000));
    expect(row.accountName).toBe("Everyday Checking");
    expect(row.lastSeenAt).toEqual(new Date(2026, 6, 3));
    expect(result.totalBalance).toBe(500);
  });

  it("writes a report dated the same as the stored one, or later", async () => {
    respond(report("510.00", REPORTED));
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 4));
    expect(Number(stored().lastBalance)).toBe(510);

    respond(report("520.00", REPORTED + DAY));
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 5));
    const row = stored();
    expect(Number(row.lastBalance)).toBe(520);
    expect(row.lastBalanceDate).toEqual(new Date((REPORTED + DAY) * 1000));
  });

  it("an undated report counts as seen now: it replaces a dated one, and a dated one replaces it", async () => {
    const undated = (balance: string) =>
      sfAccountSet({
        accounts: [
          sfAccount({
            id: "A",
            name: "Checking",
            balance,
            "balance-date": undefined,
            holdings: undefined,
            transactions: [],
          }),
        ],
      });
    respond(undated("530.00"));
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 6));
    expect(Number(stored().lastBalance)).toBe(530);
    expect(stored().lastBalanceDate).toBeNull();

    respond(report("540.00", REPORTED - DAY));
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 7));
    const row = stored();
    expect(Number(row.lastBalance)).toBe(540);
    expect(row.lastBalanceDate).toEqual(new Date((REPORTED - DAY) * 1000));
  });

  it("an answer that lists an account twice keeps the newer-dated copy", async () => {
    respond(
      sfAccountSet({
        accounts: [
          copy("560.00", REPORTED + 2 * DAY),
          copy("550.00", REPORTED + DAY),
        ],
      }),
    );
    const result = await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 8));
    const row = stored();
    expect(Number(row.lastBalance)).toBe(560);
    expect(row.lastBalanceDate).toEqual(new Date((REPORTED + 2 * DAY) * 1000));
    expect(result.totalBalance).toBe(560);
  });

  it("a stale copy listed after the newer one doesn't void the newer one's transactions", async () => {
    const day = (iso: string) => Math.floor(Date.parse(iso) / 1000);
    const fund = (balanceDate: number, transactions: unknown[]) =>
      sfAccount({
        id: "B",
        name: "Brokerage",
        balance: "1050.00",
        "balance-date": balanceDate,
        transactions,
      });
    respond(
      sfAccountSet({
        accounts: [
          copy("570.00", day("2026-07-20T12:00:00Z")),
          fund(day("2026-07-20T12:00:00Z"), [
            sfTransaction({ id: "TRN-B", posted: day("2026-07-19T12:00:00Z") }),
          ]),
          fund(day("2026-07-18T12:00:00Z"), []),
        ],
      }),
    );
    await runSimplefinSync(ctx.rawDb, new Date(2026, 6, 20));
    const accountB = ctx.db
      .select()
      .from(ctx.schema.simplefinAccounts)
      .all()
      .find((r) => r.externalAccountId === "B")!;
    const rows = ctx.db
      .select()
      .from(ctx.schema.investmentTransactions)
      .all()
      .filter((r) => r.simplefinAccountId === accountB.id);
    expect(rows.map((r) => [r.externalId, r.voidedAt])).toEqual([
      ["TRN-B", null],
    ]);
  });
});
