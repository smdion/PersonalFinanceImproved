/**
 * Roth basis year-end rollover, called from routers/performance's finalizeYear transaction.
 * Its own table because Roth basis is kept per owner, even on a jointly-labeled account.
 */
import { eq, and } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import { toNumber } from "@/lib/utils/numbers";
import { writeStamp } from "@/lib/utils/clock";
import { computeRothBasisRollover } from "@/lib/pure/accounts/roth-basis-rollover";
import type { Db, DbOrTx } from "@/lib/db";

/** One (account, owner, year) Roth basis save: the fields the user entered. */
export type RothBasisEntry = {
  performanceAccountId: number;
  ownerPersonId: number;
  year: number;
  contributionBasis?: string;
  conversionBasis?: string;
  latestConversionYear?: number | null;
  notes?: string | null;
};

/**
 * Writes only the fields `entry` holds; an entry with none writes nothing.
 * Saving clears isSeeded. Only an entry with both figures creates the row,
 * and only for an owner among the people.
 */
export async function saveRothBasisEntry(
  db: DbOrTx,
  entry: RothBasisEntry,
): Promise<void> {
  const { performanceAccountId, ownerPersonId, year, ...entered } = entry;
  if (Object.keys(entered).length === 0) return;
  const [owner] = await db
    .select({ id: schema.people.id })
    .from(schema.people)
    .where(eq(schema.people.id, ownerPersonId));
  if (!owner)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "This account's owner isn't among the household's people, so its Roth basis isn't saved. Set its owner first.",
    });
  const set = { ...entered, isSeeded: false, updatedAt: writeStamp() };
  const { contributionBasis, conversionBasis } = entered;
  if (contributionBasis !== undefined && conversionBasis !== undefined) {
    await db
      .insert(schema.accountBasis)
      .values({
        performanceAccountId,
        ownerPersonId,
        year,
        ...set,
        contributionBasis,
        conversionBasis,
      })
      .onConflictDoUpdate({
        target: [
          schema.accountBasis.performanceAccountId,
          schema.accountBasis.ownerPersonId,
          schema.accountBasis.year,
        ],
        set,
      });
    return;
  }
  const updated = await db
    .update(schema.accountBasis)
    .set(set)
    .where(
      and(
        eq(schema.accountBasis.performanceAccountId, performanceAccountId),
        eq(schema.accountBasis.ownerPersonId, ownerPersonId),
        eq(schema.accountBasis.year, year),
      ),
    )
    .returning({ id: schema.accountBasis.id });
  if (updated.length === 0)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "A new Roth basis row needs both its contribution and conversion basis",
    });
}

/**
 * Finalize the year's non-finalized rothBasis rows and seed next year's with the same
 * values. A no-op without rows: an account with no basis is never created at $0.
 */
export async function finalizeRothBasisForYear(
  tx: Db,
  year: number,
): Promise<void> {
  const rowsAtYear = await tx
    .select()
    .from(schema.accountBasis)
    .where(
      and(
        eq(schema.accountBasis.year, year),
        eq(schema.accountBasis.isFinalized, false),
      ),
    );

  if (rowsAtYear.length === 0) return;

  const nextYear = year + 1;
  const existingNext = await tx
    .select({
      performanceAccountId: schema.accountBasis.performanceAccountId,
      ownerPersonId: schema.accountBasis.ownerPersonId,
    })
    .from(schema.accountBasis)
    .where(eq(schema.accountBasis.year, nextYear));
  const existingNextYearPairs = new Set(
    existingNext.map((r) => `${r.performanceAccountId}|${r.ownerPersonId}`),
  );

  const { idsToFinalize, rowsToSeed } = computeRothBasisRollover(
    rowsAtYear.map((r) => ({
      id: r.id,
      performanceAccountId: r.performanceAccountId,
      ownerPersonId: r.ownerPersonId,
      year: r.year,
      contributionBasis: toNumber(r.contributionBasis),
      conversionBasis: toNumber(r.conversionBasis),
      latestConversionYear: r.latestConversionYear,
      isFinalized: r.isFinalized,
    })),
    existingNextYearPairs,
  );

  for (const id of idsToFinalize) {
    await tx
      .update(schema.accountBasis)
      .set({ isFinalized: true })
      .where(eq(schema.accountBasis.id, id));
  }

  if (rowsToSeed.length > 0) {
    await tx
      .insert(schema.accountBasis)
      .values(
        rowsToSeed.map((r) => ({
          performanceAccountId: r.performanceAccountId,
          ownerPersonId: r.ownerPersonId,
          year: r.year,
          contributionBasis: r.contributionBasis,
          conversionBasis: r.conversionBasis,
          latestConversionYear: r.latestConversionYear,
          isSeeded: true,
        })),
      )
      .onConflictDoNothing();
  }
}
