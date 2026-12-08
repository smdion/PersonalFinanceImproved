/** A year's gross income, as finalizing records it and the live year-end row shows it. */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import type { SalaryProfileActiveMap } from "@/lib/pure/household/compensation";
import { yearGrossIncome } from "@/lib/pure/investments/finalize-year";

/** `year`'s gross income (`yearGrossIncome`): each person's historical_salaries row for the year,
 *  else (the as-of year only) their current job's pay on the active Salary Profile (`salaries`).
 *  `people`: the household's, read with it. */
export async function loadYearGross(
  db: DbOrTx,
  salaries: SalaryProfileActiveMap,
  asOf: Date,
  year = asOf.getFullYear(),
) {
  // One after another: finalizing reads them inside its transaction.
  const rows = await db
    .select()
    .from(schema.historicalSalaries)
    .where(eq(schema.historicalSalaries.year, year));
  const people = await db.select().from(schema.people);
  const jobs = await db.select().from(schema.jobs);
  const byPerson = new Map(rows.map((r) => [r.personId, r]));
  const income = yearGrossIncome(
    year,
    asOf.getFullYear(),
    people,
    jobs,
    byPerson,
    salaries,
    asOf,
  );
  return { ...income, people };
}
