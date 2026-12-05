/** Debts other than the mortgage (Liabilities page): list with payoff estimates, admin edits, and the other-liabilities summary. */
import { asc, eq } from "drizzle-orm";
import { z } from "zod/v4";
import { createTRPCRouter, protectedProcedure, adminProcedure } from "../trpc";
import * as schema from "@/lib/db/schema";
import { toNumber, toNumberOrNull } from "@/lib/utils/numbers";
import { zDecimal, zNonNegativeDecimal } from "@/lib/utils/zod-fields";
import { debtKindSchema } from "@/lib/config/enum-values.schema";
import { isCalendarDate } from "@/lib/utils/date";
import { debtPayoffEstimate } from "@/lib/pure/debts/debts";
import { debtBalance, isOpenDebt } from "@/lib/pure/debts/debt-balance";
import { getEffectiveOtherLiabilities } from "@/server/services/debts/other-liabilities";
import { dropMappingsTo } from "@/server/data/delete-references";
import { personForSave } from "@/server/services/household/person-for-save";

const zDate = z.string().refine(isCalendarDate, "Not a date (YYYY-MM-DD)");
/** Annual rate as a fraction: 0 ≤ r < 1 (6.5% is 0.065, not 6.5). */
const zRate = zDecimal.refine((v) => Number(v) >= 0 && Number(v) < 1, {
  message: "Enter the rate as a fraction (6.5% is 0.065)",
});

const debtFields = {
  name: z.string().trim().min(1),
  kind: debtKindSchema,
  ownerPersonId: z.number().int().positive().nullable(),
  balance: zNonNegativeDecimal,
  balanceAsOf: zDate,
  originalAmount: zNonNegativeDecimal.nullable().optional(),
  interestRate: zRate.nullable().optional(),
  monthlyPayment: zNonNegativeDecimal.nullable().optional(),
  openedDate: zDate.nullable().optional(),
  paidOffDate: zDate.nullable().optional(),
  notes: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
  /** What the loan bought cost (a car's price) — 20/3/8's down payment. */
  purchasePrice: zNonNegativeDecimal.nullable().optional(),
  termMonths: z.number().int().positive().max(600).nullable().optional(),
};

export const debtsRouter = createTRPCRouter({
  /** Every debt (open first), with its payoff estimate. */
  list: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select()
      .from(schema.debts)
      .orderBy(asc(schema.debts.sortOrder), asc(schema.debts.id));
    const today = ctx.scope.today;
    return rows.map((d) => {
      const now = debtBalance(d);
      const row = {
        ...d,
        balance: toNumber(d.balance),
        purchasePrice: toNumberOrNull(d.purchasePrice),
        apiBalance: toNumberOrNull(d.apiBalance),
        /** What's owed now: the pulled balance while one is set. */
        currentBalance: now.balance,
        currentBalanceAsOf: now.asOf,
        originalAmount: toNumberOrNull(d.originalAmount),
        interestRate: toNumberOrNull(d.interestRate),
        monthlyPayment: toNumberOrNull(d.monthlyPayment),
        open: isOpenDebt(d, today),
      };
      return {
        ...row,
        ...debtPayoffEstimate(
          { ...row, balance: now.balance, balanceAsOf: now.asOf },
          today,
        ),
      };
    });
  }),

  /** Other liabilities and its parts — the same figure net worth uses. */
  computeSummary: protectedProcedure.query(async ({ ctx }) => {
    const { manual, itemized, creditCardMapped, total } =
      await getEffectiveOtherLiabilities(ctx.db, { asOf: ctx.scope.asOf });
    return { manual, itemized, creditCardMapped, total };
  }),

  create: adminProcedure
    .input(z.object(debtFields))
    .mutation(async ({ ctx, input }) => {
      await personForSave(ctx.db, { sent: input.ownerPersonId }, "this debt");
      const [row] = await ctx.db
        .insert(schema.debts)
        .values({
          ...input,
          originalAmount: input.originalAmount ?? null,
          interestRate: input.interestRate ?? null,
          monthlyPayment: input.monthlyPayment ?? null,
          openedDate: input.openedDate ?? null,
          paidOffDate: input.paidOffDate ?? null,
          notes: input.notes ?? null,
          purchasePrice: input.purchasePrice ?? null,
          termMonths: input.termMonths ?? null,
        })
        .returning();
      return row;
    }),

  update: adminProcedure
    .input(
      z
        .object(debtFields)
        .partial()
        .extend({ id: z.number().int().positive() }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...fields } = input;
      if (fields.ownerPersonId != null) {
        const [stored] = await ctx.db
          .select({ ownerPersonId: schema.debts.ownerPersonId })
          .from(schema.debts)
          .where(eq(schema.debts.id, id));
        const person = {
          sent: fields.ownerPersonId,
          stored: stored?.ownerPersonId,
        };
        await personForSave(ctx.db, person, "this debt");
      }
      const set = Object.fromEntries(
        Object.entries(fields).filter(([, v]) => v !== undefined),
      );
      if (Object.keys(set).length)
        await ctx.db
          .update(schema.debts)
          .set(set)
          .where(eq(schema.debts.id, id));
      return { ok: true };
    }),

  // Only the date changes: the last balance stays as history (and as the
  // balance again if the payoff date is cleared) — the paid-off date alone
  // takes it out of every open total.
  /** Paid off on `date`, keeping its last balance. */
  markPaidOff: adminProcedure
    .input(z.object({ id: z.number().int().positive(), date: zDate }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(schema.debts)
        .set({ paidOffDate: input.date })
        .where(eq(schema.debts.id, input.id));
      return { ok: true };
    }),

  /** Delete a debt and the budget-API mappings that point at it. */
  delete: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await dropMappingsTo(tx, { debtId: input.id });
        await tx.delete(schema.debts).where(eq(schema.debts.id, input.id));
      });
      return { ok: true };
    }),
});
