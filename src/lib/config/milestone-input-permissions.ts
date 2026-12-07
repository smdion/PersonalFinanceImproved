import type { Permission } from "./permissions";

/** The permission each optional milestone input needs (admins hold all). A
 *  viewer without it reads none of that input, so it judges as null. Read by
 *  the Milestones page and by the server's recording of reached milestones. */
export const MILESTONE_INPUT_PERMISSION = {
  holdings: "portfolio",
  buyingMonths: "portfolio",
  brokerageGoals: "brokerage",
} as const satisfies Record<string, Permission>;
