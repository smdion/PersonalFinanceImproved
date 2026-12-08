// The Zod schemas for a projection request's profile selection, apart
// from profile-selection.ts so the client pages that build one skip Zod.
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";

/** One phase's spending: a Budget Profile and column, or a typed annual
 *  amount. A typed amount sets the total while the profile and column
 *  still date expense endings. */
const budgetSourceSchema = z
  .object({
    profileId: zId.optional(),
    column: z.number().int().min(0).optional(),
    annualExpenses: z.number().min(0).optional(),
  })
  .strict();

export const profileSelectionSchema = z
  .object({
    salary: zId.optional(),
    contribution: zId.optional(),
    retirement: zId.optional(),
    accumulationBudget: budgetSourceSchema.optional(),
  })
  .strict();

export type ProfileSelection = z.infer<typeof profileSelectionSchema>;

/** What a page's projection runs on: its profiles and its snapshot (none: the latest). */
export type ProjectionRequest = {
  selection: ProfileSelection;
  snapshotId?: number;
};

/** The picks a budget or savings request takes: its pay profiles. Null or
 *  absent is the active one (an id still loading, or a Plan missing that kind). */
export const payProfileSelectionSchema = z
  .object({
    contribution: zId.nullable().optional(),
    salary: zId.nullable().optional(),
  })
  .strict();

export type PayProfileSelection = z.infer<typeof payProfileSelectionSchema>;

/** The paycheck and contribution summaries' pay profile fields, spread into
 *  both inputs so the pay stub and the contribution cards read alike.
 *  Absent is the active one. */
export const summaryProfileIdFields = {
  contributionProfileId: zId.optional(),
  salaryProfileId: zId.optional(),
};
