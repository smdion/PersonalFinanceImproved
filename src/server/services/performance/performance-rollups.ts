/**
 * Keeps `annual_performance` in step with `account_performance` edits: `captureYearRollups`
 * before the write, `syncYearRollups` after, same transaction. An open year is rebuilt from the
 * account rows; a finalized year (authoritative) moves only by the edit's change, lifetime onward.
 */
import { and, eq, gt, lt, max } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { HALF_CENT } from "@/lib/constants";
import {
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
} from "@/lib/config/display-labels";
import {
  addRollups,
  rollupByCategory,
  rollupDeltas,
  sumAccounts,
  type Rollup,
} from "@/lib/pure/investments/returns";
import { toNumber } from "@/lib/utils/numbers";
import {
  latestByCategory,
  lifetimeAfter,
  lifetimeFrom,
  portfolioRow,
  rowColumns,
  type YearRow,
} from "@/lib/pure/investments/year-row-values";
import type { DbOrTx } from "@/lib/db";
import { lockForTransaction } from "@/server/data/lock-row";
import {
  buildPerfAccountLookups,
  getEffectiveCategory,
  money,
  rebasedStoredReturn,
  rowRollup,
  storedReturnAfterEdit,
  type AnnualRowEdit,
} from "@/lib/pure/investments/annual-rollups";

type AnnualRow = typeof schema.annualPerformance.$inferSelect;

/** One performance year's lock: callers take several years in ascending order. */
export function lockPerformanceYear(tx: DbOrTx, year: number): Promise<void> {
  return lockForTransaction(tx, `performance-year:${year}`);
}

/** A year's per-category sums, taken before an edit. */
type YearRollups = { year: number; byCategory: Map<string, Rollup> };

/** Takes every lock the year's sync can write under first (held to the transaction's end): the
 *  year's, so two edits to it can't both carry their change, and a finalized year's later years. */
export async function captureYearRollups(
  tx: DbOrTx,
  year: number,
): Promise<YearRollups> {
  await lockPerformanceYear(tx, year);
  const [finalized] = await tx
    .select({ id: schema.annualPerformance.id })
    .from(schema.annualPerformance)
    .where(
      and(
        eq(schema.annualPerformance.year, year),
        eq(schema.annualPerformance.isFinalized, true),
      ),
    )
    .limit(1);
  if (finalized) await lockLaterYears(tx, year);
  return readYearRollups(tx, year);
}

/** A finalized year's change moves every later year's lifetimes: their locks, ascending, through
 *  one past the last stored year (a finalize's next year), re-read until no later year appears. */
async function lockLaterYears(tx: DbOrTx, year: number): Promise<void> {
  let next = year + 1;
  let last = await lastStoredYear(tx);
  while (next <= last + 1) {
    for (; next <= last + 1; next++) await lockPerformanceYear(tx, next);
    last = await lastStoredYear(tx);
  }
}

async function lastStoredYear(tx: DbOrTx): Promise<number> {
  const [annual] = await tx
    .select({ year: max(schema.annualPerformance.year) })
    .from(schema.annualPerformance);
  const [account] = await tx
    .select({ year: max(schema.accountPerformance.year) })
    .from(schema.accountPerformance);
  return Math.max(annual?.year ?? -Infinity, account?.year ?? -Infinity);
}

async function readYearRollups(tx: DbOrTx, year: number): Promise<YearRollups> {
  // One query at a time: `tx` is usually a transaction's single connection.
  const rows = await tx
    .select()
    .from(schema.accountPerformance)
    .where(eq(schema.accountPerformance.year, year));
  const perfAccounts = await tx.select().from(schema.performanceAccounts);
  const byId = buildPerfAccountLookups(perfAccounts);
  return {
    year,
    byCategory: rollupByCategory(rows, (r) => getEffectiveCategory(r, byId)),
  };
}

/** Bring `before.year`'s rollups in step with its account rows after an edit, under the locks
 *  `before`'s capture took. */
export async function syncYearRollups(
  tx: DbOrTx,
  before: YearRollups,
): Promise<void> {
  const after = await readYearRollups(tx, before.year);
  await applyYearRollups(tx, before, after);
}

/** Moves `before.year`'s stored rows from the `before` sums to the `after` sums. */
async function applyYearRollups(
  tx: DbOrTx,
  before: YearRollups,
  after: YearRollups,
): Promise<void> {
  const { year } = before;
  const yearRows = await tx
    .select()
    .from(schema.annualPerformance)
    .where(eq(schema.annualPerformance.year, year));
  const prevRows = await tx
    .select()
    .from(schema.annualPerformance)
    .where(lt(schema.annualPerformance.year, year));
  const finalized = yearRows.some((r) => r.isFinalized);
  if (finalized) {
    await carryEditIntoLockedYear(tx, year, before, after, yearRows, prevRows);
  } else {
    await rebuildOpenYear(tx, year, before, after, yearRows, prevRows);
  }
}

async function rebuildOpenYear(
  tx: DbOrTx,
  year: number,
  before: YearRollups,
  after: YearRollups,
  yearRows: AnnualRow[],
  prevRows: AnnualRow[],
): Promise<void> {
  const existing = new Map(yearRows.map((r) => [r.category, r]));
  // A stored category the edit left with no account rows (an account changed
  // type) is rebuilt with no flows, as a finalized year's carried edit leaves it.
  const rebuilt = new Map(after.byCategory);
  for (const category of before.byCategory.keys())
    if (!rebuilt.has(category) && existing.has(category))
      rebuilt.set(category, sumAccounts([]));
  if (rebuilt.size === 0) return;
  const prev = latestByCategory(prevRows);
  const isCurrentYear = yearRows.some((r) => r.isCurrentYear);

  const upsert = async (category: string, yearRow: YearRow) => {
    const values = rowColumns(yearRow);
    const row = existing.get(category);
    if (row) {
      await tx
        .update(schema.annualPerformance)
        .set(values)
        .where(eq(schema.annualPerformance.id, row.id));
    } else {
      await tx
        .insert(schema.annualPerformance)
        .values({ year, category, isCurrentYear, ...values });
    }
  };

  const categories = new Map<string, YearRow>();
  for (const [category, sums] of rebuilt) {
    const lifetime = lifetimeFrom(
      prev.get(category),
      existing.get(category),
      sums,
    );
    const row = { sums, lifetime };
    categories.set(category, row);
    await upsert(category, row);
  }
  await upsert(
    PERF_CATEGORY_PORTFOLIO,
    portfolioRow(categories, yearRows, prevRows),
  );

  // Retirement is a read-time rollup over account-type categories; a stored
  // row would only ever be a stale copy.
  const stray = existing.get(PERF_CATEGORY_RETIREMENT);
  if (stray)
    await tx
      .delete(schema.annualPerformance)
      .where(eq(schema.annualPerformance.id, stray.id));
}

async function carryEditIntoLockedYear(
  tx: DbOrTx,
  year: number,
  before: YearRollups,
  after: YearRollups,
  yearRows: AnnualRow[],
  prevRows: AnnualRow[],
): Promise<void> {
  const deltas = rollupDeltas(before.byCategory, after.byCategory);
  if (deltas.size === 0) return;
  const existing = new Map(yearRows.map((r) => [r.category, r]));
  const prev = latestByCategory(prevRows);

  const carry = async (category: string, d: Rollup) => {
    const row = existing.get(category);
    if (!row) {
      // The edit put money in a category the locked year has no row for
      // (an account moved there): the row is just that category's figures.
      const sums = after.byCategory.get(category) ?? d;
      await tx.insert(schema.annualPerformance).values({
        year,
        category,
        ...rowColumns({
          sums,
          lifetime: lifetimeAfter(prev.get(category), sums),
        }),
        isFinalized: true,
        isImmutable: yearRows.some((r) => r.isImmutable),
      });
    } else {
      const was = rowRollup(row);
      const now = addRollups(was, d);
      await tx
        .update(schema.annualPerformance)
        .set({
          beginningBalance: money(now.beginBal),
          totalContributions: money(now.contribs),
          yearlyGainLoss: money(now.gainLoss),
          endingBalance: money(now.endBal),
          employerContributions: money(now.employer),
          distributions: money(now.distributions),
          fees: money(now.fees),
          rollovers: money(now.rollovers),
          annualReturnPct: rebasedStoredReturn(row, d),
          ...lifetimeMovedBy(row, d),
        })
        .where(eq(schema.annualPerformance.id, row.id));
    }
    await carryLifetimeForward(tx, year, category, d);
  };

  for (const [category, d] of deltas) await carry(category, d);
  // Portfolio moves by the net change (an account changing category nets
  // to nothing there).
  const net = rollupDeltas(
    new Map(),
    new Map([
      [
        PERF_CATEGORY_PORTFOLIO,
        Array.from(deltas.values()).reduce(addRollups, sumAccounts([])),
      ],
    ]),
  ).get(PERF_CATEGORY_PORTFOLIO);
  if (!net) return;
  if (existing.has(PERF_CATEGORY_PORTFOLIO))
    await carry(PERF_CATEGORY_PORTFOLIO, net);
  // No stored Portfolio row this year (the page sums one on read): later
  // years' stored Portfolio lifetime totals still include this year.
  else await carryLifetimeForward(tx, year, PERF_CATEGORY_PORTFOLIO, net);
}

/** Later years' lifetime totals in `category` move by what the edit moved, under their locks
 *  (lockLaterYears). */
async function carryLifetimeForward(
  tx: DbOrTx,
  year: number,
  category: string,
  d: Rollup,
): Promise<void> {
  if (
    Math.abs(d.gainLoss) < HALF_CENT &&
    Math.abs(d.contribs) < HALF_CENT &&
    Math.abs(d.employer) < HALF_CENT
  )
    return;
  const later = await tx
    .select()
    .from(schema.annualPerformance)
    .where(
      and(
        eq(schema.annualPerformance.category, category),
        gt(schema.annualPerformance.year, year),
      ),
    );
  for (const r of later) {
    await tx
      .update(schema.annualPerformance)
      .set(lifetimeMovedBy(r, d))
      .where(eq(schema.annualPerformance.id, r.id));
  }
}

/** A row's stored lifetime moved by a change in its year's flows: the one
 *  step a locked year's edit and an open row's edit both take. */
function lifetimeMovedBy(row: AnnualRow, d: Rollup) {
  return {
    lifetimeGains: money(toNumber(row.lifetimeGains) + d.gainLoss),
    lifetimeContributions: money(
      toNumber(row.lifetimeContributions) + d.contribs,
    ),
    lifetimeMatch: money(toNumber(row.lifetimeMatch) + d.employer),
  };
}

/** An edit to a category row's own figures. A finalized row takes an account edit's path
 *  (applyYearRollups). An open row takes one write: its return follows its flows
 *  (storedReturnAfterEdit) and its lifetime moves with them. A sent return is stored. */
export async function editAnnualRow(
  tx: DbOrTx,
  before: AnnualRow,
  edit: AnnualRowEdit,
): Promise<void> {
  const { year, category } = before;
  const was = new Map([[category, rowRollup(before)]]);
  const now = new Map([[category, rowRollup({ ...before, ...edit })]]);
  const d = rollupDeltas(was, now).get(category);
  if (d && before.isFinalized) {
    await lockLaterYears(tx, year);
    await applyYearRollups(
      tx,
      { year, byCategory: was },
      { year, byCategory: now },
    );
    if (edit.annualReturnPct !== undefined)
      await tx
        .update(schema.annualPerformance)
        .set({ annualReturnPct: edit.annualReturnPct })
        .where(eq(schema.annualPerformance.id, before.id));
    return;
  }
  await tx
    .update(schema.annualPerformance)
    .set({
      ...edit,
      ...(d && edit.annualReturnPct === undefined
        ? { annualReturnPct: storedReturnAfterEdit(before, d) }
        : {}),
      ...(d ? lifetimeMovedBy(before, d) : {}),
    })
    .where(eq(schema.annualPerformance.id, before.id));
}
