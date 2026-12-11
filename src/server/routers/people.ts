import { z } from "zod/v4";
import { TRPCError } from "@trpc/server";
import { eq, asc, and } from "drizzle-orm";
import { createTRPCRouter, protectedProcedure, adminProcedure } from "../trpc";
import * as schema from "@/lib/db/schema";
import { deleteJobsAndEntries } from "@/server/data/delete-jobs";
import {
  getPrimaryPerson,
  peopleWithResolvedPrimary,
} from "@/lib/pure/household/primary-person";
import {
  clearOtherPrimaryPeople,
  getAllPeople,
  lockPeopleRows,
} from "@/server/data/people";
import { storeSpousePair } from "@/server/services/household/spouse-pair";
import { lockFirstRetirementProfile } from "@/server/services/profiles/first-retirement-profile";
import { addPersonToRetirementProfile } from "@/server/services/profiles/duplicate-retirement-profile";
import { updateInputOf, zCalendarDate, zId } from "@/lib/utils/zod-fields";
import { speculativeJobValues } from "@/server/data/jobs";
import { firstRow } from "@/lib/utils/first-row";

// --- Zod schemas ---

const personInput = z.object({
  name: z.string().min(1),
  dateOfBirth: zCalendarDate,
  isPrimaryUser: z.boolean().default(false),
  /** Enrolled in Medicare Part D. Left out: a new person is enrolled, an edit keeps what's
   *  stored. */
  medicarePartD: z.boolean().optional(),
});

export const peopleProcedures = {
  people: createTRPCRouter({
    /** Every person in the household, by id; `alsoMarkedPrimary` on anyone marked primary who
     *  isn't the primary person. */
    list: protectedProcedure.query(async ({ ctx }) =>
      peopleWithResolvedPrimary(await getAllPeople(ctx.db)),
    ),
    /**
     * Add a person with their speculative-job peg and their rows in every Retirement profile
     * (cloned from the primary person's); returns the person. Marked primary, they replace the
     * primary person.
     */
    create: adminProcedure
      .input(personInput)
      .mutation(async ({ ctx, input }) => {
        return ctx.db.transaction(async (tx) => {
          if (input.isPrimaryUser) await lockPeopleRows(tx);
          // Resolved BEFORE inserting the new person: existing retirement_profile
          // rows are cloned from these people, never from the new one.
          const existingPeople = await tx
            .select()
            .from(schema.people)
            .orderBy(asc(schema.people.id));
          const primaryPerson = getPrimaryPerson(existingPeople);

          const person = await tx
            .insert(schema.people)
            .values(input)
            .returning()
            .then((r) => r[0]!);
          if (person.isPrimaryUser)
            await clearOtherPrimaryPeople(tx, person.id);
          // Provision the speculative-job peg with the person, inserted directly (not
          // via jobs.create) to skip materializeExtraPaycheckSavings.
          await tx
            .insert(schema.jobs)
            .values(speculativeJobValues(person.id, ctx.scope.asOf));

          // Completeness invariant: every profile holds rows for every person. Under the
          // first-profile lock, so a concurrent first profile includes this person or is seen.
          await lockFirstRetirementProfile(tx);
          const existingProfiles = await tx
            .select({ id: schema.retirementProfiles.id })
            .from(schema.retirementProfiles);
          for (const profile of existingProfiles)
            await addPersonToRetirementProfile(
              tx,
              { profileId: profile.id, sourceProfileId: profile.id },
              person.id,
              primaryPerson?.id,
            );

          return person;
        });
      }),
    /** Saves a person; marked primary, they replace the primary person. */
    update: adminProcedure
      .input(updateInputOf(personInput))
      .mutation(({ ctx, input: { id, ...data } }) =>
        ctx.db.transaction(async (tx) => {
          if (data.isPrimaryUser) await lockPeopleRows(tx);
          const person = await tx
            .update(schema.people)
            .set(data)
            .where(eq(schema.people.id, id))
            .returning()
            .then(firstRow);
          if (data.isPrimaryUser && person)
            await clearOtherPrimaryPeople(tx, person.id);
          return person;
        }),
      ),
    /**
     * Stores (or with null clears) a person's spouse on the household's joint return: one pair,
     * each row naming the other; linking replaces any earlier pair. Returns everyone.
     */
    setSpouse: adminProcedure
      .input(
        z.object({
          id: zId,
          spousePersonId: zId.nullable(),
        }),
      )
      .mutation(({ ctx, input: { id, spousePersonId } }) =>
        storeSpousePair(ctx.db, id, spousePersonId),
      ),
    /**
     * Refused while they own a debt, are the primary person, or have a real job or Roth basis;
     * their speculative job, retirement rows and changes by year go with them.
     */
    delete: adminProcedure
      .input(z.object({ id: zId }))
      .mutation(async ({ ctx, input }) => {
        // Debts they own block the delete (owner_person_id restrict) —
        // say so instead of surfacing the foreign-key error.
        const owned = await ctx.db
          .select({ name: schema.debts.name })
          .from(schema.debts)
          .where(eq(schema.debts.ownerPersonId, input.id));
        if (owned.length > 0)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `They own ${owned.map((d) => d.name).join(", ")} on Liabilities — make it joint, reassign or delete it first`,
          });
        // The household's own retirement settings live on the primary
        // person's rows: someone else must be primary first.
        const everyone = await ctx.db.select().from(schema.people);
        if (everyone.length > 1 && getPrimaryPerson(everyone)?.id === input.id)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "They're the primary person — make someone else primary first",
          });
        // A real job or recorded Roth basis is history: block with a
        // clear reason rather than the foreign-key error.
        const [realJob] = await ctx.db
          .select({ id: schema.jobs.id })
          .from(schema.jobs)
          .where(
            and(
              eq(schema.jobs.personId, input.id),
              eq(schema.jobs.isSpeculative, false),
            ),
          )
          .limit(1);
        if (realJob)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "They have a job on record — delete their jobs on Paycheck first",
          });
        const [basis] = await ctx.db
          .select({ id: schema.accountBasis.id })
          .from(schema.accountBasis)
          .where(eq(schema.accountBasis.ownerPersonId, input.id))
          .limit(1);
        if (basis)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "They have Roth basis recorded on an account — remove it first",
          });
        // The speculative-job peg is not employment history: delete it (and its Salary
        // Profile entries) in the same transaction so it never blocks the delete via the jobs FK.
        return ctx.db.transaction(async (tx) => {
          const speculative = await tx
            .select({ id: schema.jobs.id })
            .from(schema.jobs)
            .where(
              and(
                eq(schema.jobs.personId, input.id),
                eq(schema.jobs.isSpeculative, true),
              ),
            );
          await deleteJobsAndEntries(
            tx,
            speculative.map((j) => j.id),
          );
          // Deleting them unlinks their spouse's row too (ON DELETE SET NULL).
          await lockPeopleRows(tx);
          // Their per-profile retirement rows and changes by year are
          // settings about them, not history: they go with them.
          await tx
            .delete(schema.retirementSettings)
            .where(eq(schema.retirementSettings.personId, input.id));
          await tx
            .delete(schema.retirementSalaryOverrides)
            .where(eq(schema.retirementSalaryOverrides.personId, input.id));
          await tx
            .delete(schema.retirementBudgetOverrides)
            .where(eq(schema.retirementBudgetOverrides.personId, input.id));
          return tx.delete(schema.people).where(eq(schema.people.id, input.id));
        });
      }),
  }),
};
