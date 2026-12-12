/** Which jobs are current: one filter for every read of the household's current jobs. */
import { and, eq, isNull } from "drizzle-orm";
import * as schema from "@/lib/db/schema";

/** The where clause for a current job: not ended, and not a speculative placeholder. */
export function isCurrentJob() {
  return and(isNull(schema.jobs.endDate), eq(schema.jobs.isSpeculative, false));
}
