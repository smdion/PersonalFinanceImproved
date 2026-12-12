/** Paycheck router for gross-to-net pay calculations including federal tax withholding (no state tax), pre-tax deductions, and per-period contribution breakdowns. */
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { computePaycheckSummary } from "@/server/services/paycheck/summary";
import { zPaycheckSummaryInput } from "@/server/services/paycheck/paycheck-setup";
import { listJobNetPays } from "@/server/services/paycheck/storable-net-pay";
import { earningsProcedures } from "./paycheck/earnings";
import { deductionsProcedures } from "./paycheck/deductions";

export const paycheckRouter = createTRPCRouter({
  ...earningsProcedures,
  ...deductionsProcedures,
  /**
   * Each person's paycheck, gross to net, and the household's income and tax, under the active
   * Salary and Contribution profiles or the ones named, with the What-If tab's edits on top.
   */
  computeSummary: protectedProcedure
    .input(zPaycheckSummaryInput)
    .query(({ ctx, input }) => computePaycheckSummary(ctx, input)),
  /** Each current job's net pay per check as an extra-paycheck routing stores it, or why it has none. */
  listJobNetPays: protectedProcedure.query(({ ctx }) =>
    listJobNetPays(ctx.db, ctx.scope.asOf),
  ),
});
