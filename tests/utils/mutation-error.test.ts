/**
 * friendlyMutationError — the global mutation-error toast copy mapper.
 */
import { describe, it, expect } from "vitest";
import { z, ZodError } from "zod/v4";
import {
  errorText,
  friendlyMutationError,
  serverSentence,
} from "@/lib/utils/mutation-error";

describe("friendlyMutationError", () => {
  it("passes a hand-written BAD_REQUEST message straight through", () => {
    expect(
      friendlyMutationError({
        message: "One of the pasted amounts isn't a valid number.",
        data: { code: "BAD_REQUEST" },
      }),
    ).toBe("One of the pasted amounts isn't a valid number.");
  });

  it("passes a PRECONDITION_FAILED refusal's sentence straight through", () => {
    const refusal = {
      message: "They're the primary person — make someone else primary first",
      data: { code: "PRECONDITION_FAILED" },
    };
    expect(friendlyMutationError(refusal)).toBe(refusal.message);
    expect(serverSentence(refusal)).toBe(refusal.message);
  });

  it("maps FORBIDDEN / NOT_FOUND / CONFLICT to friendly copy, ignoring the raw message", () => {
    expect(
      friendlyMutationError({
        message: 'permission "budget" required',
        data: { code: "FORBIDDEN" },
      }),
    ).toBe("You don't have permission to do that.");
    expect(
      friendlyMutationError({
        message: "row not found",
        data: { code: "NOT_FOUND" },
      }),
    ).toMatch(/couldn't be found/);
    expect(friendlyMutationError({ data: { code: "CONFLICT" } })).toMatch(
      /conflicts with the current data/,
    );
  });

  it("never surfaces an INTERNAL_SERVER_ERROR message", () => {
    const out = friendlyMutationError({
      message:
        'duplicate key value violates unique constraint "budget_items_pkey"',
      data: { code: "INTERNAL_SERVER_ERROR" },
    });
    expect(out).not.toMatch(/constraint|duplicate key/);
    expect(out).toMatch(/on our end/);
  });

  it("surfaces the first field issue from a Zod input error, not the JSON dump", () => {
    const out = friendlyMutationError({
      message:
        '[{"code":"too_small","path":["amount"],"message":"Number must be positive"}]',
      data: {
        code: "BAD_REQUEST",
        zodError: {
          formErrors: [],
          fieldErrors: { amount: ["Number must be positive"] },
        },
      },
    });
    expect(out).toBe("Invalid input: Number must be positive");
  });

  it("handles a bare network error (no data.code) with a connectivity message", () => {
    expect(friendlyMutationError({ message: "Failed to fetch" })).toMatch(
      /reach the server/,
    );
  });

  it("returns null (no toast) for a deliberately-aborted request", () => {
    expect(
      friendlyMutationError({ data: { code: "CLIENT_CLOSED_REQUEST" } }),
    ).toBeNull();
  });

  it("consumes the exact shape trpc.ts's errorFormatter produces (z.flattenError)", () => {
    // Mirrors src/server/trpc.ts: BAD_REQUEST whose cause is a ZodError →
    // data.zodError = z.flattenError(cause).
    let flattened: unknown;
    try {
      z.object({ amount: z.number().positive() }).parse({ amount: -5 });
    } catch (err) {
      expect(err).toBeInstanceOf(ZodError);
      flattened = z.flattenError(err as ZodError);
    }
    const out = friendlyMutationError({
      message: "irrelevant raw json",
      data: { code: "BAD_REQUEST", zodError: flattened as never },
    });
    expect(out).toMatch(/^Invalid input: /);
    expect(out).not.toMatch(/[[{]/); // no JSON punctuation leaked through
  });

  it("falls back to a generic line for anything unrecognized", () => {
    expect(friendlyMutationError({})).toBe(
      "Something went wrong. Please try again.",
    );
    expect(friendlyMutationError(null)).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("shows the server's sentence when a service failed", () => {
    expect(
      friendlyMutationError({
        message: "Sync failed: Actual: /accounts: data.0.offbudget: …",
        data: {
          code: "INTERNAL_SERVER_ERROR",
          userMessage:
            "Actual sent something Ledgr doesn't understand (data.0.offbudget). Nothing was changed.",
        },
      }),
    ).toBe(
      "Actual sent something Ledgr doesn't understand (data.0.offbudget). Nothing was changed.",
    );
  });
});

describe("errorText", () => {
  it("prefers the server's userMessage", () => {
    expect(
      errorText({
        message: "Sync failed: Actual: /accounts: data.0.offbudget",
        data: {
          userMessage: "Actual sent something Ledgr doesn't understand.",
        },
      }),
    ).toBe("Actual sent something Ledgr doesn't understand.");
  });

  it("falls back to the error's message, then to the fallback", () => {
    expect(errorText(new Error("Token expired"))).toBe("Token expired");
    expect(errorText({ message: "x", data: { userMessage: null } })).toBe("x");
    expect(errorText("boom", "unknown error")).toBe("unknown error");
    expect(errorText(null)).toBe("Unknown error");
  });
});

describe("serverSentence (the one rule for loads and saves)", () => {
  it("is a failed service's userMessage", () => {
    expect(
      serverSentence({
        message: "ECONNRESET",
        data: { code: "BAD_GATEWAY", userMessage: "YNAB didn't answer." },
      }),
    ).toBe("YNAB didn't answer.");
  });

  it("is a hand-written BAD_REQUEST's message, never a Zod dump", () => {
    expect(
      serverSentence({
        message: "Pick a date.",
        data: { code: "BAD_REQUEST" },
      }),
    ).toBe("Pick a date.");
    expect(
      serverSentence({
        message: '[{"path":["x"]}]',
        data: { code: "BAD_REQUEST", zodError: { formErrors: ["bad"] } },
      }),
    ).toBeNull();
  });

  it("is null for anything else (driver strings, network drops)", () => {
    expect(
      serverSentence({
        message: 'relation "x" does not exist',
        data: { code: "INTERNAL_SERVER_ERROR" },
      }),
    ).toBeNull();
    expect(serverSentence({ message: "Failed to fetch" })).toBeNull();
    expect(serverSentence(null)).toBeNull();
  });
});
