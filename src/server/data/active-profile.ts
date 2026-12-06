/** Which Contribution or Salary Profile is active: the one reader of its stored id. */
import { eq } from "drizzle-orm";
import { logWarnOnce } from "@/lib/logger";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import {
  SK_ACTIVE_CONTRIB_PROFILE_ID,
  SK_ACTIVE_RETIREMENT_PROFILE_ID,
  SK_ACTIVE_SALARY_PROFILE_ID,
} from "@/lib/constants/settings-keys";
import { storedRowId } from "@/lib/utils/stored-integer";

/** The app setting that holds each kind's active profile id. */
export const ACTIVE_SETTING_KEY = {
  contribution: SK_ACTIVE_CONTRIB_PROFILE_ID,
  salary: SK_ACTIVE_SALARY_PROFILE_ID,
  retirement: SK_ACTIVE_RETIREMENT_PROFILE_ID,
} as const;

type Kind = "contribution" | "salary";
const storedValue = (
  rows: readonly { key: string; value: unknown }[],
  kind: Kind,
) => rows.find((r) => r.key === ACTIVE_SETTING_KEY[kind])?.value;

/** The active Contribution or Salary Profile's id among app settings rows: null when none is
 *  set, and when the stored value isn't a positive int4 id (logged once; it stays as stored). */
export function activeProfileIdFrom(
  rows: readonly { key: string; value: unknown }[],
  kind: Kind,
): number | null {
  const raw = storedValue(rows, kind);
  if (raw == null) return null;
  const id = storedRowId(raw, null);
  if (id === null)
    logWarnOnce("active_profile_id_unreadable", `${kind}:${String(raw)}`, {
      kind,
      stored: raw,
    });
  return id;
}

/** The note for a saved active profile the read found no row for (gone, or not
 *  an id): none is active. Nothing when none is saved or the row was found. */
export function activeProfileNotes(
  rows: readonly { key: string; value: unknown }[],
  kind: Kind,
  found: boolean,
): string[] {
  if (found || storedValue(rows, kind) == null) return [];
  const [title, counted] =
    kind === "contribution"
      ? ["Contribution Profile", "contributions"]
      : ["Salary Profile", "salaries"];
  return [
    `The saved active ${title} is gone or can't be read, so none is active and no ${counted} are counted. Make one active in Profiles and Plans.`,
  ];
}

/** The active Contribution or Salary Profile's id, read from its setting (activeProfileIdFrom). */
export async function activeProfileId(
  db: Pick<Db, "select">,
  kind: "contribution" | "salary",
): Promise<number | null> {
  const rows = await db
    .select()
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, ACTIVE_SETTING_KEY[kind]));
  return activeProfileIdFrom(rows, kind);
}
