/** A snapshot's total and its per-account amounts are summed by the database.
 *  Each equals the exact sum of the stored cents on both databases: SQLite
 *  stores a decimal as text, and its sum() reads that text as floats
 *  (0.1 + 0.2 is 0.30000000000000004 there, 0.30 on PostgreSQL). Invented
 *  rows only. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import { netWorthRouter } from "@/server/routers/net-worth";

const createTestCaller = createTestCallerFor({ netWorth: netWorthRouter });

type Case = { date: string; amounts: string[]; exact: number };

/** Stored amounts whose float sum misses the exact cents (all but the
 *  ten 0.1s, which SQLite's compensated sum gets right), and the exact sum. */
const CASES: Case[] = [
  { date: "2024-01-31", amounts: ["0.1", "0.2"], exact: 0.3 },
  { date: "2024-02-29", amounts: ["0.29", "0.58"], exact: 0.87 },
  {
    date: "2024-03-31",
    amounts: ["1500000.10", "2500000.20"],
    exact: 4000000.3,
  },
  { date: "2024-04-30", amounts: ["-0.1", "-0.2"], exact: -0.3 },
  { date: "2024-05-31", amounts: Array<string>(10).fill("0.1"), exact: 1 },
];
const EXACT = CASES.map((c) => [c.date, c.exact]);

async function seeded() {
  const t = await createTestCaller(adminSession);
  const account = seedPerformanceAccount(t.db, {
    accountLabel: "Invented brokerage",
  });
  for (const c of CASES) {
    const rows = c.amounts.map((amount) => ({
      performanceAccountId: account,
      amount,
    }));
    seedSnapshot(t.db, c.date, rows);
  }
  return { ...t, account };
}

describe("snapshot sums are exact to the cent", () => {
  it("the snapshot list's total", async () => {
    const { caller, cleanup } = await seeded();
    try {
      const input = { page: 1, pageSize: 50, sortCol: "date" as const };
      const list = await caller.netWorth.listSnapshots(input);
      const totals = list.snapshots.map((s) => [s.snapshotDate, s.total]);
      expect(totals.reverse()).toEqual(EXACT);
    } finally {
      cleanup();
    }
  });

  it("the chart's total and its amount per account", async () => {
    const { caller, cleanup, account } = await seeded();
    try {
      const chart = await caller.netWorth.listSnapshotTotals();
      expect(chart.map((s) => [s.date, s.total])).toEqual(EXACT);
      const amounts = chart.map((s) => s.byAccount.map((a) => a.amount));
      expect(amounts).toEqual(CASES.map((c) => [c.exact]));
      const keys = chart.flatMap((s) => s.byAccount.map((a) => a.key));
      expect(new Set(keys)).toEqual(new Set([String(account)]));
    } finally {
      cleanup();
    }
  });
});
