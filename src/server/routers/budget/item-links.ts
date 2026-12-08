import { currentLoan } from "@/server/services/projection/engine-payload/expense-endings";
import { resolveRetirementBudget } from "@/server/services/projection/engine-payload/retirement-budget";
import { resolveRetirementProfileIdFrom } from "@/lib/pure/household/retirement-profile";
import { eq, asc, inArray, and } from "drizzle-orm";
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";
import { protectedProcedure, budgetProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import { getActiveBudgetProfile } from "@/server/data/budget-profiles";
import { portfolioAccountLabel } from "@/lib/pure/accounts/portfolio-labels";
import { TAX_TREATMENT_LABELS } from "@/lib/config/display-labels";

export const itemLinkProcedures = {
  // ── Contribution Account Linking ──

  /** The budget lines that could be a loan's payment, on the active budget
   *  profile, and which one is. */
  listMortgageItemChoices: protectedProcedure
    .input(z.object({ loanId: zId }))
    .query(async ({ ctx, input }) => {
      const [active, settings, loans, profiles, items, retirementProfiles] =
        await Promise.all([
          getActiveBudgetProfile(ctx.db),
          ctx.db.select().from(schema.appSettings),
          ctx.db.select().from(schema.mortgageLoans),
          ctx.db.select().from(schema.budgetProfiles),
          ctx.db
            .select()
            .from(schema.budgetItems)
            .orderBy(asc(schema.budgetItems.sortOrder)),
          ctx.db.select().from(schema.retirementProfiles),
        ]);
      // The working budget and the active Retirement Profile's Retirement
      // budget can be different profiles; a line is linked per profile.
      const retirementId = resolveRetirementProfileIdFrom(
        settings,
        retirementProfiles,
      );
      const retirement = retirementProfiles.find((p) => p.id === retirementId);
      const shown = profiles.filter(
        (p) =>
          p.id === active?.id || p.id === retirement?.retirementBudgetProfileId,
      );
      return {
        retirementTyped:
          resolveRetirementBudget(retirement).annualExpenses !== undefined,
        budgets: shown.map((p) => {
          const own = items.filter((i) => i.profileId === p.id);
          return {
            budgetProfileId: p.id,
            name: p.name,
            items: own.map((i) => ({ id: i.id, name: i.subcategory })),
            // A link made before a refinance still means this loan.
            linkedItemId:
              own.find(
                (i) =>
                  i.mortgageLoanId !== null &&
                  currentLoan(loans, i.mortgageLoanId)?.id === input.loanId,
              )?.id ?? null,
          };
        }),
      };
    }),

  /** Mark which line of a budget pays a loan (null clears it). A line pays
   *  one loan and a loan has one line per profile: the projection drops it
   *  after payoff. */
  setMortgageItem: budgetProcedure
    .input(
      z.object({
        budgetProfileId: zId,
        loanId: zId,
        itemId: zId.nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const loans = await tx.select().from(schema.mortgageLoans);
        const stale = loans
          .filter((l) => currentLoan(loans, l.id)?.id === input.loanId)
          .map((l) => l.id);
        await tx
          .update(schema.budgetItems)
          .set({ mortgageLoanId: null })
          .where(
            and(
              eq(schema.budgetItems.profileId, input.budgetProfileId),
              inArray(schema.budgetItems.mortgageLoanId, stale),
            ),
          );
        if (input.itemId !== null) {
          await tx
            .update(schema.budgetItems)
            .set({ mortgageLoanId: input.loanId })
            .where(
              and(
                eq(schema.budgetItems.id, input.itemId),
                eq(schema.budgetItems.profileId, input.budgetProfileId),
              ),
            );
        }
      });
      return { ok: true };
    }),

  /** Link a budget item to a specific contribution account. */
  linkContributionAccount: budgetProcedure
    .input(
      z.object({
        budgetItemId: zId,
        contributionAccountId: zId,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(schema.budgetItems)
        .set({ contributionAccountId: input.contributionAccountId })
        .where(eq(schema.budgetItems.id, input.budgetItemId));
      return { ok: true };
    }),

  /** Remove contribution account link from a budget item. */
  unlinkContributionAccount: budgetProcedure
    .input(z.object({ budgetItemId: zId }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(schema.budgetItems)
        .set({ contributionAccountId: null })
        .where(eq(schema.budgetItems.id, input.budgetItemId));
      return { ok: true };
    }),

  /** Non-payroll contribution accounts for the linking UI: jobId === null means take-home
   *  pay funds it (IRA, brokerage); job-linked ones are already on the paycheck. */
  listContributionAccountsForLinking: protectedProcedure.query(
    async ({ ctx }) => {
      const [contribs, people, perfAccounts] = await Promise.all([
        ctx.db
          .select()
          .from(schema.contributionAccounts)
          .where(eq(schema.contributionAccounts.isActive, true)),
        ctx.db.select().from(schema.people),
        ctx.db.select().from(schema.performanceAccounts),
      ]);

      const personMap = new Map(people.map((p) => [p.id, p.name]));
      const perfMap = new Map(perfAccounts.map((p) => [p.id, p]));

      // Non-payroll = no job link — these come from take-home pay
      const filtered = contribs.filter((c) => c.jobId === null);

      return filtered.map((c) => {
        const perf = c.performanceAccountId
          ? perfMap.get(c.performanceAccountId)
          : null;
        // This row's own ownership wins over the linked performance account's: a
        // joint master can hold contribution rows each with a real owner, and
        // "Joint ..." would hide whose row it is (as in portfolioAccountLabel).
        const ownerPersonId = c.ownership === "individual" ? c.personId : null;
        // Always pass a perf-shaped object: portfolioAccountLabel reads ownership
        // only from perf.ownershipType, so `undefined` would drop an unlinked joint
        // account's "Joint" prefix.
        const label = portfolioAccountLabel(
          {
            accountType: c.accountType,
            subType: c.subType,
            label: c.label,
            institution: perf?.institution ?? "",
          },
          perf
            ? {
                displayName: perf.displayName,
                accountLabel: perf.accountLabel,
                ownershipType: perf.ownershipType,
              }
            : {
                displayName: null,
                accountLabel: null,
                ownershipType: c.ownership,
              },
          ownerPersonId,
          personMap,
        );
        // One person's accounts often share owner + institution + type (Roth and
        // Traditional IRA), so tax treatment is always appended, as the Portfolio
        // page always shows it, rather than only on a detected collision.
        const taxLabel = TAX_TREATMENT_LABELS[c.taxTreatment] ?? c.taxTreatment;
        return {
          id: c.id,
          accountType: c.accountType,
          displayLabel: `${label} — ${taxLabel}`,
        };
      });
    },
  ),
};
