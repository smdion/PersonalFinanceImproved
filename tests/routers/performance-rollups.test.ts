/**
 * Every edit to a year's account rows keeps annual_performance in step —
 * through one path (syncYearRollups):
 *  - a finalized year takes only the edit's change: its category and
 *    Portfolio rows (whatever they held, overrides included) and every later
 *    lifetime total move by exactly what moved, nothing is recomputed;
 *  - an open year is rebuilt from its account rows by account type,
 *    rollovers included, and never stores a Retirement row;
 *  - a snapshot only sets ending balances when it's its year's latest and
 *    the year isn't finalized.
 */
import "./setup-mocks";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import {
  createTestCallerFor,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import { refreshSnapshotYearDerivatives } from "@/server/services/net-worth/snapshot-derivatives";
import { performanceRouter } from "@/server/routers/performance";

const createTestCaller = createTestCallerFor({
  performance: performanceRouter,
});

/** Every transaction lock taken: its name and the connection it was taken on. */
const locks = vi.hoisted(() => [] as { name: string; tx: unknown }[]);
vi.mock("@/server/data/lock-row", async (orig) => {
  const real = await orig<typeof import("@/server/data/lock-row")>();
  return {
    ...real,
    lockForTransaction: (
      ...args: Parameters<typeof real.lockForTransaction>
    ) => {
      locks.push({ tx: args[0], name: args[1] });
      return real.lockForTransaction(...args);
    },
  };
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
let t: Ctx;
let k401: number;
let brokerage: number;

const flows = {
  totalContributions: "0",
  employerContributions: "0",
  distributions: "0",
  fees: "0",
  rollovers: "0",
};

function acctRow(
  year: number,
  performanceAccountId: number,
  v: Partial<typeof schema.accountPerformance.$inferInsert>,
) {
  return t.db
    .insert(schema.accountPerformance)
    .values({
      year,
      institution: "Inst",
      accountLabel: `acct ${performanceAccountId}`,
      parentCategory: "Retirement",
      performanceAccountId,
      beginningBalance: "0",
      yearlyGainLoss: "0",
      endingBalance: "0",
      ...flows,
      ...v,
    })
    .returning({ id: schema.accountPerformance.id })
    .get().id;
}

function annual(
  year: number,
  category: string,
  v: Partial<typeof schema.annualPerformance.$inferInsert>,
) {
  t.db
    .insert(schema.annualPerformance)
    .values({
      year,
      category,
      beginningBalance: "0",
      totalContributions: "0",
      yearlyGainLoss: "0",
      endingBalance: "0",
      lifetimeGains: "0",
      lifetimeContributions: "0",
      lifetimeMatch: "0",
      ...v,
    })
    .run();
}

const row = (year: number, category: string) =>
  t.db
    .select()
    .from(schema.annualPerformance)
    .where(
      and(
        eq(schema.annualPerformance.year, year),
        eq(schema.annualPerformance.category, category),
      ),
    )
    .get();

beforeEach(async () => {
  t = await createTestCaller();
  k401 = seedPerformanceAccount(t.db, {
    accountType: "401k",
    accountLabel: "K",
  });
  brokerage = seedPerformanceAccount(t.db, {
    accountType: "brokerage",
    parentCategory: "Portfolio",
    accountLabel: "B",
  });
});
afterEach(() => t.cleanup());

describe("a finalized year takes only the edit's change", () => {
  let brokerageRow: number;
  const locked = { isFinalized: true, isImmutable: true };

  beforeEach(() => {
    acctRow(2030, k401, {
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
    });
    brokerageRow = acctRow(2030, brokerage, {
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
    });
    // Category rows match their accounts; Portfolio carries an override
    // (+50 gain) and lifetime baselines from before tracking began.
    annual(2030, "401k/IRA", {
      ...locked,
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
      lifetimeGains: "5100",
    });
    annual(2030, "Brokerage", {
      ...locked,
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
      annualReturnPct: "0.3",
      lifetimeGains: "200",
      lifetimeContributions: "300",
    });
    annual(2030, "Portfolio", {
      ...locked,
      beginningBalance: "1500",
      totalContributions: "300",
      yearlyGainLoss: "350",
      endingBalance: "2100",
      annualReturnPct: "0.2",
      lifetimeGains: "9350",
      lifetimeContributions: "40300",
    });
    annual(2031, "Brokerage", {
      lifetimeGains: "260",
      lifetimeContributions: "300",
      isCurrentYear: true,
    });
    annual(2031, "Portfolio", {
      lifetimeGains: "9500",
      lifetimeContributions: "40300",
      isCurrentYear: true,
    });
  });

  it("an account edit moves its category, Portfolio and later lifetime totals by the change", async () => {
    await t.caller.performance.updateAccount({
      id: brokerageRow,
      endingBalance: "925",
      yearlyGainLoss: "125",
    });

    const b = row(2030, "Brokerage")!;
    expect(b.endingBalance).toBe("925");
    expect(b.yearlyGainLoss).toBe("125");
    expect(b.lifetimeGains).toBe("125");
    // Stored 30% on a 200 gain = 666.67 of capital; a gain-only edit keeps it.
    expect(Number(b.annualReturnPct)).toBeCloseTo(125 / (200 / 0.3), 6);

    const p = row(2030, "Portfolio")!;
    expect(p.yearlyGainLoss).toBe("275"); // the +50 override survives
    expect(p.endingBalance).toBe("2025");
    expect(p.lifetimeGains).toBe("9275"); // baseline kept, not re-summed
    expect(p.lifetimeContributions).toBe("40300");
    expect(Number(p.annualReturnPct)).toBeCloseTo(275 / (350 / 0.2), 6);

    expect(row(2031, "Brokerage")!.lifetimeGains).toBe("185");
    expect(row(2031, "Portfolio")!.lifetimeGains).toBe("9425");
    expect(row(2030, "401k/IRA")!.lifetimeGains).toBe("5100");
    expect(row(2030, "Retirement")).toBeUndefined();
  });

  it("an edit to a category row with account rows takes the account edit's path", async () => {
    await t.caller.performance.updateAnnual({
      id: row(2030, "Brokerage")!.id,
      totalContributions: "350",
      yearlyGainLoss: "125",
      endingBalance: "975",
    });

    const b = row(2030, "Brokerage")!;
    expect(b.endingBalance).toBe("975");
    expect(b.lifetimeGains).toBe("125");
    expect(b.lifetimeContributions).toBe("350");
    // 666.67 of capital + half the added 50.
    expect(Number(b.annualReturnPct)).toBeCloseTo(125 / (200 / 0.3 + 25), 6);

    const p = row(2030, "Portfolio")!;
    expect(p.totalContributions).toBe("350");
    expect(p.yearlyGainLoss).toBe("275"); // the +50 override survives
    expect(p.endingBalance).toBe("2075");
    expect(p.lifetimeGains).toBe("9275");
    expect(p.lifetimeContributions).toBe("40350");
    expect(Number(p.annualReturnPct)).toBeCloseTo(275 / (350 / 0.2 + 25), 6);

    expect(row(2031, "Brokerage")!.lifetimeGains).toBe("185");
    expect(row(2031, "Brokerage")!.lifetimeContributions).toBe("350");
    expect(row(2031, "Portfolio")!.lifetimeGains).toBe("9425");
    expect(row(2031, "Portfolio")!.lifetimeContributions).toBe("40350");
    expect(row(2030, "401k/IRA")!.lifetimeGains).toBe("5100");
  });

  it("an edit to a category row no account row counts takes the same path", async () => {
    annual(2030, "HSA", {
      ...locked,
      beginningBalance: "400",
      totalContributions: "100",
      yearlyGainLoss: "50",
      endingBalance: "550",
      annualReturnPct: "0.1",
      lifetimeGains: "300",
      lifetimeContributions: "900",
    });
    annual(2031, "HSA", {
      lifetimeGains: "380",
      lifetimeContributions: "900",
      isCurrentYear: true,
    });
    await t.caller.performance.updateAnnual({
      id: row(2030, "HSA")!.id,
      totalContributions: "150",
      yearlyGainLoss: "70",
      endingBalance: "620",
    });

    const h = row(2030, "HSA")!;
    expect(h.endingBalance).toBe("620");
    expect(h.lifetimeGains).toBe("320");
    expect(h.lifetimeContributions).toBe("950");
    // 500 of capital + half the added 50.
    expect(Number(h.annualReturnPct)).toBeCloseTo(70 / (50 / 0.1 + 25), 6);

    const p = row(2030, "Portfolio")!;
    expect(p.totalContributions).toBe("350");
    expect(p.yearlyGainLoss).toBe("370");
    expect(p.endingBalance).toBe("2170");
    expect(p.lifetimeGains).toBe("9370");
    expect(p.lifetimeContributions).toBe("40350");

    expect(row(2031, "HSA")!.lifetimeGains).toBe("400");
    expect(row(2031, "HSA")!.lifetimeContributions).toBe("950");
    expect(row(2031, "Portfolio")!.lifetimeGains).toBe("9520");
    expect(row(2031, "Portfolio")!.lifetimeContributions).toBe("40350");
    expect(row(2030, "Brokerage")!.lifetimeGains).toBe("200");
  });

  /** Each year lock's first take, in order. */
  const yearLocks = () => [...new Set(locks.map((l) => l.name))];

  it("an account edit takes every later year's lock, ascending, through one past the last", async () => {
    locks.length = 0;
    await t.caller.performance.updateAccount({
      id: brokerageRow,
      endingBalance: "925",
      yearlyGainLoss: "125",
    });
    expect(yearLocks()).toEqual([
      "performance-year:2030",
      "performance-year:2031",
      "performance-year:2032",
    ]);
  });

  it("edits to two finalized years take the years between in order", async () => {
    const laterRow = acctRow(2032, brokerage, {
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
    });
    annual(2032, "Brokerage", {
      ...locked,
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
    });
    const sent = { ...flows, endingBalance: "1050", yearlyGainLoss: "50" };
    locks.length = 0;
    await t.caller.performance.batchUpdateAccounts({
      accounts: [
        { id: brokerageRow, ...sent },
        { id: laterRow, ...sent },
      ],
    });
    expect(yearLocks()).toEqual(
      [2030, 2031, 2032, 2033].map((y) => `performance-year:${y}`),
    );
  });

  it("an edit that changes nothing changes no rollup", async () => {
    await t.caller.performance.updateAccount({
      id: brokerageRow,
      endingBalance: "1000",
    });
    expect(row(2030, "Portfolio")!.yearlyGainLoss).toBe("350");
    expect(row(2031, "Portfolio")!.lifetimeGains).toBe("9500");
  });

  it("an account changing type moves its figures between categories; Portfolio holds", async () => {
    await t.caller.performance.performanceAccounts.update({
      id: brokerage,
      institution: "Inst",
      accountType: "ira",
      ownershipType: "individual",
      parentCategory: "Retirement",
    });
    expect(row(2030, "Brokerage")!.endingBalance).toBe("0");
    expect(row(2030, "401k/IRA")!.endingBalance).toBe("2100");
    expect(row(2030, "Portfolio")!.endingBalance).toBe("2100");
    expect(row(2030, "Retirement")).toBeUndefined();
  });
});

describe("an open year is rebuilt from its account rows", () => {
  it("by account type, rollovers included; a stored Retirement row goes", async () => {
    const id = acctRow(2032, brokerage, {
      beginningBalance: "100",
      endingBalance: "100",
    });
    acctRow(2032, k401, { beginningBalance: "1000", endingBalance: "1000" });
    annual(2031, "Brokerage", {
      isFinalized: true,
      lifetimeGains: "10",
      lifetimeContributions: "5",
    });
    annual(2032, "Retirement", { isCurrentYear: true, endingBalance: "999" });
    annual(2032, "Portfolio", { isCurrentYear: true });

    await t.caller.performance.batchUpdateAccounts({
      accounts: [
        {
          id,
          totalContributions: "50",
          employerContributions: "0",
          distributions: "0",
          rollovers: "400",
          fees: "0",
          endingBalance: "600",
          yearlyGainLoss: "50",
        },
      ],
    });

    const b = row(2032, "Brokerage")!;
    expect(b).toMatchObject({
      rollovers: "400",
      endingBalance: "600",
      lifetimeGains: "60",
      lifetimeContributions: "55",
    });
    expect(row(2032, "401k/IRA")!.endingBalance).toBe("1000");
    expect(row(2032, "Portfolio")!.endingBalance).toBe("1600");
    expect(row(2032, "Retirement")).toBeUndefined();
  });
});

describe("an account changing type in an open year leaves its old category", () => {
  let hsa: number;

  beforeEach(async () => {
    hsa = seedPerformanceAccount(t.db, {
      accountType: "hsa",
      accountLabel: "H",
    });
    annual(2031, "HSA", {
      isFinalized: true,
      endingBalance: "15000",
      lifetimeGains: "500",
      lifetimeContributions: "4000",
    });
    const id = acctRow(2032, hsa, {
      beginningBalance: "15000",
      endingBalance: "15000",
    });
    acctRow(2032, brokerage, {
      beginningBalance: "1000",
      endingBalance: "1000",
      parentCategory: "Portfolio",
    });
    await t.caller.performance.batchUpdateAccounts({
      accounts: [
        {
          id,
          ...flows,
          totalContributions: "3000",
          endingBalance: "20000",
          yearlyGainLoss: "2000",
        },
      ],
    });
    expect(row(2032, "HSA")!.endingBalance).toBe("20000");
    await t.caller.performance.performanceAccounts.update({
      id: hsa,
      institution: "Inst",
      accountType: "brokerage",
      ownershipType: "individual",
      parentCategory: "Portfolio",
    });
  });

  it("its old category's row keeps its lifetime and has no flows; Portfolio counts the money once", () => {
    expect(row(2032, "HSA")).toMatchObject({
      beginningBalance: "0",
      totalContributions: "0",
      yearlyGainLoss: "0",
      endingBalance: "0",
      lifetimeGains: "500",
      lifetimeContributions: "4000",
    });
    expect(row(2032, "Brokerage")!.endingBalance).toBe("21000");
    expect(row(2032, "Portfolio")).toMatchObject({
      endingBalance: "21000",
      totalContributions: "3000",
    });
  });

  it("the summary flags a stored row no account counts, and not the emptied one", async () => {
    annual(2032, "401k/IRA", { endingBalance: "7000" });
    const { annualRows } = await t.caller.performance.computeSummary();
    const flagged = annualRows
      .filter((r) => r.uncountedByAccounts)
      .map((r) => `${r.year} ${r.category}`);
    expect(flagged).toEqual(["2032 401k/IRA"]);
  });

  it("finalizing then stores the money once", async () => {
    await t.caller.performance.finalizeYear({ year: 2032 });
    expect(row(2032, "HSA")).toMatchObject({
      endingBalance: "0",
      isFinalized: true,
    });
    expect(row(2032, "Portfolio")).toMatchObject({
      endingBalance: "21000",
      totalContributions: "3000",
      isFinalized: true,
    });
  });
});

describe("snapshots set ending balances only when they're the year's latest", () => {
  const sync = (date: string, amount: string) =>
    t.rawDb.transaction((tx) =>
      refreshSnapshotYearDerivatives(tx, date, [
        { performanceAccountId: brokerage, amount },
      ]),
    );

  it("a back-dated snapshot leaves the year's ending alone", async () => {
    acctRow(2032, brokerage, { endingBalance: "700" });
    seedSnapshot(t.db, "2032-06-01", [
      { performanceAccountId: brokerage, amount: "700" },
    ]);
    seedSnapshot(t.db, "2032-03-01", [
      { performanceAccountId: brokerage, amount: "500" },
    ]);
    expect(await sync("2032-03-01", "500")).toBe("earlier-snapshot");
    expect(
      t.db
        .select()
        .from(schema.accountPerformance)
        .where(eq(schema.accountPerformance.year, 2032))
        .get()!.endingBalance,
    ).toBe("700");
  });

  it("a later year's snapshot doesn't make an earlier one stale", async () => {
    acctRow(2032, brokerage, { endingBalance: "700" });
    seedSnapshot(t.db, "2033-01-05", [
      { performanceAccountId: brokerage, amount: "900" },
    ]);
    seedSnapshot(t.db, "2032-12-31", [
      { performanceAccountId: brokerage, amount: "800" },
    ]);
    expect(await sync("2032-12-31", "800")).toBe("synced");
  });

  it("a finalized year is left alone", async () => {
    acctRow(2030, brokerage, { endingBalance: "700" });
    annual(2030, "Portfolio", { isFinalized: true, endingBalance: "700" });
    seedSnapshot(t.db, "2030-12-31", [
      { performanceAccountId: brokerage, amount: "800" },
    ]);
    expect(await sync("2030-12-31", "800")).toBe("year-finalized");
    expect(row(2030, "Portfolio")!.endingBalance).toBe("700");
  });
});

describe("computeSummary carries each row's checks", () => {
  it("a year that doesn't continue the last, and an ending off its year-end snapshot", async () => {
    acctRow(2031, brokerage, { beginningBalance: "100", endingBalance: "100" });
    const id = acctRow(2032, brokerage, {
      beginningBalance: "175",
      endingBalance: "175",
    });
    seedSnapshot(t.db, "2032-12-31", [
      { performanceAccountId: brokerage, amount: "180" },
    ]);
    const res = await t.caller.performance.computeSummary();
    const row = res.accountRows.find((r) => r.id === id)!;
    expect(row.checks.map((c) => [c.kind, c.amount])).toEqual([
      ["chain", 75],
      ["snapshot", -5],
    ]);
  });
});

describe("editing a row: balance, next year, preview", () => {
  const lockedYear = { isFinalized: true, isImmutable: true };
  let n: number;
  let next: number;

  beforeEach(() => {
    // 2030 finalized; 2031 open and began where 2030 ended.
    n = acctRow(2030, brokerage, {
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
    });
    next = acctRow(2031, brokerage, {
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
    });
    annual(2030, "Brokerage", {
      ...lockedYear,
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
      lifetimeGains: "700",
    });
    annual(2030, "Portfolio", {
      ...lockedYear,
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
      lifetimeGains: "700",
    });
    annual(2031, "Brokerage", { isCurrentYear: true, lifetimeGains: "800" });
    annual(2031, "Portfolio", { isCurrentYear: true, lifetimeGains: "800" });
  });

  const acct = (id: number) =>
    t.db
      .select()
      .from(schema.accountPerformance)
      .where(eq(schema.accountPerformance.id, id))
      .get()!;

  it("a balanced row's gain follows its ending; a row with a deliberate gap keeps its gain", async () => {
    await t.caller.performance.updateAccount({ id: n, endingBalance: "925" });
    expect(acct(n).yearlyGainLoss).toBe("125");

    const gap = acctRow(2032, brokerage, {
      beginningBalance: "0",
      endingBalance: "100",
      yearlyGainLoss: "60",
    });
    await t.caller.performance.updateAccount({ id: gap, endingBalance: "90" });
    expect(acct(gap).yearlyGainLoss).toBe("60");
  });

  it("chained across a finalized year: next year begins at the new ending and every later lifetime total ends where it started", async () => {
    const res = await t.caller.performance.updateAccount({
      id: n,
      endingBalance: "925",
      chainNextYear: true,
    });
    expect(res.preview!.chainable).toEqual({ nextYear: 2031, rowId: next });
    expect(acct(next)).toMatchObject({
      beginningBalance: "925",
      yearlyGainLoss: "175",
    });
    expect(row(2030, "Brokerage")!.lifetimeGains).toBe("625");
    expect(row(2031, "Brokerage")!.lifetimeGains).toBe("800");
    expect(row(2031, "Portfolio")!.lifetimeGains).toBe("800");
  });

  it("next year with a deliberate gap: only its beginning moves", async () => {
    t.db
      .update(schema.accountPerformance)
      .set({ yearlyGainLoss: "90" })
      .where(eq(schema.accountPerformance.id, next))
      .run();
    await t.caller.performance.updateAccount({
      id: n,
      endingBalance: "925",
      chainNextYear: true,
    });
    expect(acct(next)).toMatchObject({
      beginningBalance: "925",
      yearlyGainLoss: "90",
    });
  });

  it("a preview reports every change — the row, next year, rollups, checks — and writes nothing", async () => {
    const res = await t.caller.performance.updateAccount({
      id: n,
      endingBalance: "925",
      chainNextYear: true,
      dryRun: true,
    });
    const p = res.preview!;
    expect(p.accounts.find((a) => a.id === n)!.changes).toEqual([
      { field: "endingBalance", from: 1000, to: 925 },
      { field: "yearlyGainLoss", from: 200, to: 125 },
    ]);
    expect(p.accounts.find((a) => a.id === next)!.changes).toEqual([
      { field: "beginningBalance", from: 1000, to: 925 },
      { field: "yearlyGainLoss", from: 100, to: 175 },
    ]);
    expect(
      p.rollups.find((r) => r.year === 2030 && r.category === "Portfolio")!
        .changes,
    ).toContainEqual({ field: "lifetimeGains", from: 700, to: 625 });
    expect(p.checks[n]).toEqual([]);

    expect(acct(n).endingBalance).toBe("1000");
    expect(acct(next).beginningBalance).toBe("1000");
    expect(row(2030, "Portfolio")!.lifetimeGains).toBe("700");
    const stamp = t.db
      .select()
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, "performance_last_updated"))
      .get();
    expect(stamp).toBeUndefined();
  });
});

describe("a finalized year with no stored Portfolio row", () => {
  it("later years' Portfolio lifetime totals still carry the change", async () => {
    const id = acctRow(2030, k401, {
      beginningBalance: "1000",
      totalContributions: "-500",
      endingBalance: "500",
    });
    annual(2030, "401k/IRA", {
      isFinalized: true,
      beginningBalance: "1000",
      totalContributions: "-500",
      endingBalance: "500",
      lifetimeContributions: "9500",
    });
    annual(2031, "401k/IRA", {
      isFinalized: true,
      lifetimeContributions: "9500",
    });
    annual(2031, "Portfolio", {
      isFinalized: true,
      lifetimeContributions: "12000",
    });
    await t.caller.performance.updateAccount({
      id,
      totalContributions: "0",
      rollovers: "-500",
    });
    expect(row(2030, "Portfolio")).toBeUndefined();
    expect(row(2031, "401k/IRA")!.lifetimeContributions).toBe("10000");
    expect(row(2031, "Portfolio")!.lifetimeContributions).toBe("12500");
  });
});

describe("an open category's first row keeps what it carried in", () => {
  const gains = (category: string) =>
    Number(row(2024, category)!.lifetimeGains);
  const open2024 = {
    beginningBalance: "1000",
    yearlyGainLoss: "100",
    endingBalance: "1100",
  };

  it("through an account edit, then a finalize with no reviewed figures", async () => {
    const id = acctRow(2024, k401, open2024);
    annual(2024, "401k/IRA", { ...open2024, lifetimeGains: "900" });
    await t.caller.performance.updateAccount({
      id,
      yearlyGainLoss: "150",
      endingBalance: "1150",
    });
    // 800 carried in + 150.
    expect(gains("401k/IRA")).toBe(950);
    await t.caller.performance.finalizeYear({ year: 2024 });
    expect(gains("401k/IRA")).toBe(950);
  });

  it("through an edit to its flows, with account rows or as a category-only row", async () => {
    acctRow(2024, k401, open2024);
    annual(2024, "401k/IRA", { ...open2024, lifetimeGains: "900" });
    annual(2024, "HSA", {
      ...open2024,
      yearlyGainLoss: "50",
      lifetimeGains: "250",
    });
    for (const [category, gain, lifetime] of [
      ["401k/IRA", "130", 930],
      ["HSA", "70", 270],
    ] as const) {
      await t.caller.performance.updateAnnual({
        id: row(2024, category)!.id,
        yearlyGainLoss: gain,
      });
      expect(gains(category)).toBe(lifetime);
    }
  });

  it("an edit to its flows moves the lifetime in one transaction, under the year's lock", async () => {
    annual(2024, "HSA", { ...open2024, lifetimeGains: "250" });
    locks.length = 0;
    await t.caller.performance.updateAnnual({
      id: row(2024, "HSA")!.id,
      yearlyGainLoss: "70",
    });
    // 250 + (70 − 100).
    expect(gains("HSA")).toBe(220);
    expect(locks.map((l) => l.name)).toEqual(["performance-year:2024"]);
    // Taken on the transaction's connection, not the procedure's db.
    expect(locks[0]!.tx).not.toBe(t.rawDb);
  });
});

describe("an edit to a category row's own flows keeps its return true to them", () => {
  const locked = { isFinalized: true, isImmutable: true };
  const stored = (year: number, category: string) =>
    row(year, category)!.annualReturnPct;
  const shown = async (year: number, category: string) =>
    (await t.caller.performance.computeSummary()).annualRows.find(
      (r) => r.year === year && r.category === category,
    )!.annualReturnPct;

  it("a finalized row's return keeps its basis, as an account edit's does", async () => {
    // A seeded 30% on a 200 gain: capital 666.67 (its flows give 650).
    annual(2022, "HSA", {
      ...locked,
      beginningBalance: "500",
      totalContributions: "300",
      yearlyGainLoss: "200",
      endingBalance: "1000",
      annualReturnPct: "0.3",
    });
    await t.caller.performance.updateAnnual({
      id: row(2022, "HSA")!.id,
      yearlyGainLoss: "260",
      endingBalance: "1060",
    });
    // 260 ÷ (200 ÷ 0.3).
    expect(Number(stored(2022, "HSA"))).toBeCloseTo(0.39, 6);
    expect(await shown(2022, "HSA")).toBeCloseTo(0.39, 6);
  });

  it("an edit that moves no flow the return reads leaves it", async () => {
    annual(2022, "HSA", {
      ...locked,
      beginningBalance: "500",
      yearlyGainLoss: "200",
      endingBalance: "700",
      annualReturnPct: "0.3",
    });
    await t.caller.performance.updateAnnual({
      id: row(2022, "HSA")!.id,
      endingBalance: "710",
    });
    expect(Number(stored(2022, "HSA"))).toBe(0.3);
  });

  it("a return sent with the edit is the one stored", async () => {
    annual(2022, "HSA", {
      ...locked,
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
      annualReturnPct: "0.1",
    });
    await t.caller.performance.updateAnnual({
      id: row(2022, "HSA")!.id,
      yearlyGainLoss: "150",
      annualReturnPct: "0.2",
    });
    expect(Number(stored(2022, "HSA"))).toBe(0.2);
  });

  it("an open row's return is read from its new flows, and finalizing locks that one", async () => {
    // A 401(k) account row lets the year finalize; HSA is a category-only row.
    acctRow(2024, k401, {
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
    });
    annual(2024, "HSA", {
      beginningBalance: "1000",
      yearlyGainLoss: "100",
      endingBalance: "1100",
      annualReturnPct: "0.1",
    });
    await t.caller.performance.updateAnnual({
      id: row(2024, "HSA")!.id,
      yearlyGainLoss: "150",
      endingBalance: "1150",
    });
    expect(stored(2024, "HSA")).toBeNull();
    expect(await shown(2024, "HSA")).toBeCloseTo(0.15, 6);
    await t.caller.performance.finalizeYear({ year: 2024 });
    expect(await shown(2024, "HSA")).toBeCloseTo(0.15, 6);
  });
});
