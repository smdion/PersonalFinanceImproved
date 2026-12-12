/** The one read of a service's saved connection credentials
 *  (api_connections.config, an encrypted envelope): none saved, saved but
 *  unreadable, or the config its writer stored. */
import "server-only";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { readEncryptedConfig } from "@/lib/crypto";
import {
  CREDENTIAL_SHAPES,
  type CredentialConfig,
  type CredentialService,
} from "@/lib/db/shapes/credentials";

type Connection = typeof schema.apiConnections.$inferSelect;

/** Unreadable: not an envelope, one this ENCRYPTION_KEY can't open, or one
 *  missing a field (logged once). Ledgr treats it as missing and writes
 *  nothing; only a save replaces it. */
export type StoredCredentials<S extends CredentialService> =
  | { status: "none" }
  | { status: "unreadable"; connection: Connection }
  | { status: "ok"; connection: Connection; config: CredentialConfig<S> };

/** A service's status as its Settings card reads it: never a credential. */
export function credentialsStatus(saved: StoredCredentials<CredentialService>) {
  return {
    credentials: saved.status,
    lastSyncedAt:
      saved.status === "none" ? null : saved.connection.lastSyncedAt,
  };
}

/** `service`'s saved credentials as read. */
export async function readStoredCredentials<S extends CredentialService>(
  db: DbOrTx,
  service: S,
): Promise<StoredCredentials<S>> {
  const rows = await db
    .select()
    .from(schema.apiConnections)
    .where(eq(schema.apiConnections.service, service))
    .limit(1);
  const connection = rows[0];
  if (!connection) return { status: "none" };
  const read = readEncryptedConfig(
    connection.config,
    `api_connections.config (${service})`,
    CREDENTIAL_SHAPES[service],
  );
  return read.readable
    ? { status: "ok", connection, config: read.value }
    : { status: "unreadable", connection };
}
