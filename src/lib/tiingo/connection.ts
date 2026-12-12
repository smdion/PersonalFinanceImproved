/**
 * Tiingo connection storage — one api_connections row (service = "tiingo")
 * holding the API key in an encrypted envelope, same pattern as
 * saveSimplefinConnection in server/services/sync/simplefin/sync.ts.
 */
import "server-only";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { encryptJson } from "@/lib/crypto";
import type { Db } from "@/lib/db";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import type { CredentialConfig } from "@/lib/db/shapes/credentials";

const TIINGO_SERVICE = "tiingo";

/** The API key, or null when none is saved or it can't be read: either way
 *  nothing is fetched, and Settings names an unreadable one. */
export async function getTiingoApiKey(db: Db): Promise<string | null> {
  const saved = await readStoredCredentials(db, TIINGO_SERVICE);
  return saved.status === "ok" ? saved.config.apiKey : null;
}

export async function saveTiingoConnection(db: Db, apiKey: string) {
  const config = encryptJson({
    apiKey,
  } satisfies CredentialConfig<typeof TIINGO_SERVICE>);
  // eslint-disable-next-line no-restricted-syntax -- encrypted envelope stored in the generic ApiConfig jsonb column, same pattern as saveSimplefinConnection() in server/services/sync/simplefin/sync.ts
  const storedConfig = config as unknown as schema.ApiConfig;
  await db
    .insert(schema.apiConnections)
    .values({ service: TIINGO_SERVICE, config: storedConfig })
    .onConflictDoUpdate({
      target: schema.apiConnections.service,
      set: { config: storedConfig },
    });
}

export async function removeTiingoConnection(db: Db) {
  await db
    .delete(schema.apiConnections)
    .where(eq(schema.apiConnections.service, TIINGO_SERVICE));
}
