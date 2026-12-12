/** AES-256-GCM at-rest encryption for secrets with ENCRYPTION_KEY (32 bytes, base64; envelope
 *  format in crypto-envelope.ts). Defends against backup leaks, not against code execution in
 *  the running app. */

import "server-only";
import type { z } from "zod/v4";
import { logWarnOnce } from "@/lib/logger";
import { isRecord } from "@/lib/utils/is-record";
import {
  decryptStringWithKey,
  encryptStringWithKey,
  isEncryptedEnvelope,
  parseEncryptionKey,
  type EncryptedEnvelope,
} from "./crypto-envelope";

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  cachedKey ??= parseEncryptionKey(process.env.ENCRYPTION_KEY);
  return cachedKey;
}

/** Encrypt a UTF-8 string. Throws if ENCRYPTION_KEY is missing/invalid. */
export function encryptString(plaintext: string): EncryptedEnvelope {
  return encryptStringWithKey(getKey(), plaintext);
}

/** Decrypt an envelope. Throws on auth-tag mismatch or wrong key. */
export function decryptString(envelope: EncryptedEnvelope): string {
  return decryptStringWithKey(getKey(), envelope);
}

/**
 * Encrypt a JSON-serializable object. Returns an envelope.
 * Use this for api_connections.config and similar JSONB columns.
 */
export function encryptJson(jsonPayload: unknown): EncryptedEnvelope {
  return encryptString(JSON.stringify(jsonPayload));
}

/** Why a stored config can't be read. */
export type UnreadableReason =
  | "not-encrypted"
  | "undecryptable"
  | "not-json"
  | "not-an-object"
  | "incomplete";

/** A stored config as read, or why it can't be: never the value itself. */
export type StoredConfigRead<T> =
  { readable: true; value: T } | { readable: false; reason: UnreadableReason };

/** Logged once per source, naming why (and any refused field), never a value. */
function unreadable(
  source: string,
  reason: UnreadableReason,
  fields?: string[],
): { readable: false; reason: UnreadableReason } {
  logWarnOnce("stored_config_unreadable", source, { source, reason, fields });
  return { readable: false, reason };
}

/**
 * A stored config decrypted and checked against `shape`. One that isn't an
 * envelope, that this ENCRYPTION_KEY can't open, or that `shape` refuses reads
 * as unreadable: its caller treats it as missing, and nothing is written.
 */
export function readEncryptedConfig<S extends z.ZodType>(
  stored: unknown,
  source: string,
  shape: S,
): StoredConfigRead<z.output<S>> {
  if (!isEncryptedEnvelope(stored)) return unreadable(source, "not-encrypted");
  const key = getKey();
  let text: string | undefined;
  let parsed: { value: unknown } | undefined;
  try {
    text = decryptStringWithKey(key, stored);
    parsed = { value: JSON.parse(text) };
  } catch {
    // A wrong key or a changed envelope leaves no text; other text isn't JSON.
  }
  if (text === undefined) return unreadable(source, "undecryptable");
  if (!parsed) return unreadable(source, "not-json");
  if (!isRecord(parsed.value)) return unreadable(source, "not-an-object");
  const read = shape.safeParse(parsed.value);
  if (!read.success)
    return unreadable(
      source,
      "incomplete",
      read.error.issues.map((i) => i.path.join(".")),
    );
  return { readable: true, value: read.data };
}
