/** The SimpleFIN access URL as saved (api_connections.config). */
import "server-only";
import type { DbOrTx } from "@/lib/db";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import type { CredentialConfig } from "@/lib/db/shapes/credentials";
import {
  unreadableCredentialsNote,
  type CanTake,
} from "@/lib/config/display-labels";

export type SimplefinConfig = CredentialConfig<"simplefin">;

/** The saved access URL, or why there is none, worded for its reader. One
 *  Ledgr can't read reads as none: nothing is fetched with it. */
export async function readAccessUrl(
  db: DbOrTx,
  canTake: CanTake,
): Promise<{ ok: true; accessUrl: string } | { ok: false; error: string }> {
  const saved = await readStoredCredentials(db, "simplefin");
  if (saved.status === "ok")
    return { ok: true, accessUrl: saved.config.accessUrl };
  return {
    ok: false,
    error:
      saved.status === "none"
        ? "No SimpleFIN connection configured"
        : unreadableCredentialsNote("SimpleFIN access URL", canTake),
  };
}
