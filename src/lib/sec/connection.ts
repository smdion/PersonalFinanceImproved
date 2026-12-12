/**
 * SEC connection — the contact SEC requires in every request's User-Agent
 * (its fair-access policy). One api_connections row (service = "sec") with
 * the contact in an encrypted envelope, same pattern as Tiingo.
 */
import "server-only";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { encryptJson } from "@/lib/crypto";
import type { Db } from "@/lib/db";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import type { CredentialConfig } from "@/lib/db/shapes/credentials";

const SEC_SERVICE = "sec";

/** The contact, or null when SEC isn't set up or its contact can't be read:
 *  either way nothing is fetched, and Settings names an unreadable one. */
export async function getSecContact(db: Db): Promise<string | null> {
  const saved = await readStoredCredentials(db, SEC_SERVICE);
  return saved.status === "ok" ? saved.config.contactEmail : null;
}

export async function saveSecConnection(db: Db, contactEmail: string) {
  const config = encryptJson({
    contactEmail,
  } satisfies CredentialConfig<typeof SEC_SERVICE>);
  // eslint-disable-next-line no-restricted-syntax -- encrypted envelope stored in the generic ApiConfig jsonb column, same pattern as saveTiingoConnection()
  const storedConfig = config as unknown as schema.ApiConfig;
  await db
    .insert(schema.apiConnections)
    .values({ service: SEC_SERVICE, config: storedConfig })
    .onConflictDoUpdate({
      target: schema.apiConnections.service,
      set: { config: storedConfig },
    });
}

export async function removeSecConnection(db: Db) {
  await db
    .delete(schema.apiConnections)
    .where(eq(schema.apiConnections.service, SEC_SERVICE));
}
