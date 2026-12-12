/** The IRS limits a calendar year reads, for the pages' caps: the projection's limits rule. */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { SK_IRS_LIMIT_GROWTH_RATE } from "@/lib/constants/settings-keys";
import { HELD_LIMIT_KEYS } from "@/lib/config/tax-limit-keys";
import { resolveTaxParams } from "@/lib/pure/tax/resolve-tax-params";
import {
  readIrsLimitGrowthRate,
  yearIrsLimits,
} from "@/lib/pure/tax/stored-tax-year";

/**
 * The IRS limits `year` reads: the newest stored year's at or before it (else the oldest), grown
 * from that year at the IRS limit growth rate, by the projection's picker and growth
 * (`yearIrsLimits`). No stored limits at all throws, as the paycheck and the projection do.
 */
export async function loadYearIrsLimits(
  db: Db,
  year: number,
): Promise<Record<string, number>> {
  const [rows, growthSetting] = await Promise.all([
    db.select().from(schema.contributionLimits),
    db
      .select()
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, SK_IRS_LIMIT_GROWTH_RATE)),
  ]);
  const stored = resolveTaxParams(
    {
      vintage: [],
      contributionLimits: rows,
      withholdingBrackets: [],
      ltcgBrackets: [],
      irmaaBrackets: [],
      fpl: [],
    },
    year,
  );
  return yearIrsLimits(
    {
      limits: stored.limits,
      limitsYear: stored.resolvedYear,
      held: HELD_LIMIT_KEYS,
    },
    year,
    readIrsLimitGrowthRate(growthSetting[0]?.value).rate,
  ).limits;
}
