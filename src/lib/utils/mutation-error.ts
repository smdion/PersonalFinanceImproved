/**
 * One user-facing sentence for a failed mutation's global toast, or null to
 * suppress it. Only a refusal's hand-written message is shown raw; everything
 * else maps by `data.code` (Zod failures arrive flattened in `data.zodError`).
 */

type ZodFlattened = {
  formErrors?: string[];
  fieldErrors?: Record<string, string[] | undefined>;
};

type TrpcClientErrorShape = {
  message?: string;
  data?: {
    code?: string;
    zodError?: ZodFlattened | null;
    /** Written by the server when a service failed (trpc.ts). */
    userMessage?: string | null;
  } | null;
};

const CODE_COPY: Record<string, string> = {
  UNAUTHORIZED: "Please sign in and try again.",
  FORBIDDEN: "You don't have permission to do that.",
  NOT_FOUND: "That item couldn't be found — it may have been deleted.",
  CONFLICT:
    "That change conflicts with the current data — reload and try again.",
  TIMEOUT: "The request timed out. Please try again.",
  TOO_MANY_REQUESTS: "Too many requests — wait a moment and try again.",
  PAYLOAD_TOO_LARGE: "That request was too large to process.",
  UNPROCESSABLE_CONTENT: "Please check the values you entered.",
  INTERNAL_SERVER_ERROR: "Something went wrong on our end. Please try again.",
  // Codes not listed here (PARSE_ERROR, METHOD_NOT_SUPPORTED, BAD_GATEWAY,
  // …) fall through to GENERIC below.
};

const GENERIC = "Something went wrong. Please try again.";

/** Refusals: the server writes their message for the user. */
const REFUSAL_CODES = new Set(["BAD_REQUEST", "PRECONDITION_FAILED"]);

/** A thrown value read as a tRPC client error (every field optional). */
function shapeOf(error: unknown): TrpcClientErrorShape {
  return (error ?? {}) as TrpcClientErrorShape;
}

/**
 * The one failure rule for loads and saves: the sentence the
 * server wrote for the user when it wrote one, a failed service's
 * `userMessage` or a refusal's hand-written message (never a Zod dump); else null.
 */
export function serverSentence(error: unknown): string | null {
  const e = shapeOf(error);
  if (e.data?.userMessage) return e.data.userMessage;
  const code = e.data?.code;
  if (code && REFUSAL_CODES.has(code) && !e.data?.zodError && e.message)
    return e.message;
  return null;
}

/**
 * @returns the toast copy, or `null` when the failure shouldn't be toasted
 *   at all (a deliberately-aborted request).
 */
export function friendlyMutationError(error: unknown): string | null {
  const e = shapeOf(error);
  const code = e.data?.code;

  // Aborted by the user / by TanStack on unmount — not an error to report.
  if (code === "CLIENT_CLOSED_REQUEST") return null;

  const written = serverSentence(error);
  if (written) return written;

  // Zod input-validation failure — surface the first concrete field issue,
  // never the stringified-JSON `message`.
  const zod = e.data?.zodError;
  if (zod) {
    const first =
      Object.values(zod.fieldErrors ?? {})
        .flat()
        .find((m): m is string => !!m) ?? (zod.formErrors ?? []).find(Boolean);
    return first
      ? `Invalid input: ${first}`
      : "Please check the values you entered.";
  }

  if (code && code in CODE_COPY) return CODE_COPY[code]!;

  // No `data.code` at all → the response never reached tRPC's formatter
  // (network drop, aborted fetch, a proxy error page). Don't diagnose the
  // cause — a server outage lands here too.
  if (code === undefined && e.message) {
    return "Couldn't reach the server. Please try again.";
  }

  return GENERIC;
}

/**
 * Inline error text for a screen: the server's sentence when a service
 * failed, else the error's own message (else `fallback`).
 */
export function errorText(error: unknown, fallback = "Unknown error"): string {
  const e = shapeOf(error);
  if (e.data?.userMessage) return e.data.userMessage;
  return typeof e.message === "string" ? e.message : fallback;
}
