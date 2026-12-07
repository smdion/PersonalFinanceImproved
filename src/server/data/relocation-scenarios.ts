/** The Relocation tool's saved comparisons. */
import { desc } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { relocationScenarioFieldsSchema } from "@/lib/db/shapes/relocation-scenario";

/** Every saved comparison, newest first. A row whose params the Relocation
 *  queries can't take reads as params null, which the tool names; the row
 *  stays as stored. */
export async function listRelocationScenarios(db: Db) {
  const rows = await db
    .select()
    .from(schema.relocationScenarios)
    .orderBy(desc(schema.relocationScenarios.updatedAt));
  return rows.map((row) => {
    const read = relocationScenarioFieldsSchema.safeParse(row.params);
    return { ...row, params: read.success ? read.data : null };
  });
}
