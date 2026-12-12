/**
 * Tests for src/lib/crypto.ts — AES-256-GCM at-rest encryption.
 *
 * These tests use a deterministic ENCRYPTION_KEY set in beforeAll/afterAll
 * so they don't pollute the rest of the suite.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { z } from "zod/v4";
import {
  encryptString,
  decryptString,
  encryptJson,
  decryptJson,
  readEncryptedConfig,
} from "@/lib/crypto";
import {
  encryptStringWithKey,
  isEncryptedEnvelope,
} from "@/lib/crypto-envelope";

const anything = z.unknown();
const tokenConfig = z.object({ accessToken: z.string(), budgetId: z.string() });

const TEST_KEY = randomBytes(32).toString("base64");
let originalKey: string | undefined;

beforeAll(() => {
  originalKey = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = TEST_KEY;
  // Force the module-level cached key to refresh on next call by re-importing.
  // The cache is per-process, so the first call after this line picks up TEST_KEY.
});

afterAll(() => {
  if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = originalKey;
});

describe("encryptString / decryptString", () => {
  it("round-trips a UTF-8 string", () => {
    const plain = "hunter2-with-special-chars-éñ漢";
    const env = encryptString(plain);
    expect(decryptString(env)).toBe(plain);
  });

  it("produces a different ciphertext each call (random IV)", () => {
    const plain = "same input";
    const a = encryptString(plain);
    const b = encryptString(plain);
    expect(a.ct).not.toBe(b.ct);
    expect(a.iv).not.toBe(b.iv);
    // Both still decrypt to the same plaintext.
    expect(decryptString(a)).toBe(plain);
    expect(decryptString(b)).toBe(plain);
  });

  it("envelope has the expected shape", () => {
    const env = encryptString("x");
    expect(env.v).toBe(1);
    expect(typeof env.iv).toBe("string");
    expect(typeof env.tag).toBe("string");
    expect(typeof env.ct).toBe("string");
  });

  it("decrypt throws on tampered ciphertext", () => {
    const env = encryptString("important secret");
    // Flip a byte in the ciphertext.
    const tamperedCt = Buffer.from(env.ct, "base64");
    tamperedCt[0] = tamperedCt[0]! ^ 0xff;
    expect(() =>
      decryptString({ ...env, ct: tamperedCt.toString("base64") }),
    ).toThrow();
  });

  it("decrypt throws on tampered auth tag", () => {
    const env = encryptString("important secret");
    const tamperedTag = Buffer.from(env.tag, "base64");
    tamperedTag[0] = tamperedTag[0]! ^ 0xff;
    expect(() =>
      decryptString({ ...env, tag: tamperedTag.toString("base64") }),
    ).toThrow();
  });
});

describe("encryptJson / decryptJson", () => {
  it("round-trips an object", () => {
    const config = {
      accessToken: "ynab-tok-abc123",
      budgetId: "deadbeef-1111-2222-3333-444455556666",
    };
    const env = encryptJson(config);
    expect(decryptJson(env, "test_config", anything)).toEqual(config);
  });

  it("round-trips nested objects + arrays", () => {
    const value = {
      nested: { a: 1, b: [1, 2, 3] },
      list: [{ x: "y" }, { x: "z" }],
    };
    const env = encryptJson(value);
    expect(decryptJson(env, "test_value", anything)).toEqual(value);
  });
});

describe("isEncryptedEnvelope", () => {
  it("recognizes a valid envelope", () => {
    const env = encryptString("test");
    expect(isEncryptedEnvelope(env)).toBe(true);
  });

  it("rejects plaintext objects (legacy api_connections.config)", () => {
    expect(
      isEncryptedEnvelope({
        accessToken: "plain-token",
        budgetId: "plain-id",
      }),
    ).toBe(false);
  });

  it("rejects partial envelopes (missing v)", () => {
    expect(isEncryptedEnvelope({ iv: "x", tag: "y", ct: "z" })).toBe(false);
  });

  it("rejects null and primitives", () => {
    expect(isEncryptedEnvelope(null)).toBe(false);
    expect(isEncryptedEnvelope(undefined)).toBe(false);
    expect(isEncryptedEnvelope("string")).toBe(false);
    expect(isEncryptedEnvelope(42)).toBe(false);
  });

  it("rejects envelope with wrong version", () => {
    expect(isEncryptedEnvelope({ v: 99, iv: "x", tag: "y", ct: "z" })).toBe(
      false,
    );
  });
});

describe("decryptJson reads only an envelope", () => {
  it("decrypts an envelope", () => {
    const config = { accessToken: "encrypted-tok", budgetId: "abc" };
    const env = encryptJson(config);
    expect(decryptJson(env, "test_config", anything)).toEqual(config);
  });

  it("throws on anything else, naming the source and never the value", () => {
    const plain = { accessToken: "plain-tok", budgetId: "abc" };
    for (const stored of [plain, null, undefined, JSON.stringify(plain)]) {
      expect(() => decryptJson(stored, "test_plain", anything)).toThrow(
        /^test_plain is not an encrypted envelope/,
      );
      try {
        decryptJson(stored, "test_plain", anything);
      } catch (e) {
        expect(String(e)).not.toContain("plain-tok");
      }
    }
  });
});

describe("readEncryptedConfig reads a stored config leniently", () => {
  const otherKey = randomBytes(32);
  const secret = "made-up-secret-tok";
  const spyLog = () => vi.spyOn(console, "log").mockImplementation(() => {});
  const logged = (spy: ReturnType<typeof spyLog>) =>
    spy.mock.calls.map((c) => String(c[0]));

  it("reads an envelope as its value", () => {
    const config = { accessToken: secret, budgetId: "abc" };
    expect(
      readEncryptedConfig(encryptJson(config), "test_ok", tokenConfig),
    ).toEqual({ readable: true, value: config });
  });

  it("reads a config that isn't an envelope as unreadable, logged once, never the value", () => {
    const spy = spyLog();
    try {
      const plain = { accessToken: secret, budgetId: "abc" };
      for (const stored of [plain, null, JSON.stringify(plain), 42])
        expect(readEncryptedConfig(stored, "test_not_enc", anything)).toEqual({
          readable: false,
          reason: "not-encrypted",
        });
      const lines = logged(spy);
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        event: "stored_config_unreadable",
        source: "test_not_enc",
        reason: "not-encrypted",
      });
      expect(lines.join("")).not.toContain(secret);
    } finally {
      spy.mockRestore();
    }
  });

  it("reads an envelope this key can't open as unreadable, logged once, never the value", () => {
    const spy = spyLog();
    try {
      const foreign = encryptStringWithKey(
        otherKey,
        JSON.stringify({ accessToken: secret }),
      );
      for (const stored of [foreign, foreign])
        expect(readEncryptedConfig(stored, "test_foreign", anything)).toEqual({
          readable: false,
          reason: "undecryptable",
        });
      expect(
        readEncryptedConfig(encryptString("not json"), "test_text", anything),
      ).toEqual({ readable: false, reason: "not-json" });
      const lines = logged(spy);
      expect(lines).toHaveLength(2);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        event: "stored_config_unreadable",
        source: "test_foreign",
        reason: "undecryptable",
      });
      expect(lines.join("")).not.toContain(secret);
    } finally {
      spy.mockRestore();
    }
  });

  it("reads a config its shape refuses as unreadable, naming the field, never a value", () => {
    const spy = spyLog();
    try {
      for (const partial of [
        { accessToken: secret },
        { accessToken: secret, budgetId: "" },
      ])
        expect(
          readEncryptedConfig(
            encryptJson(partial),
            "test_incomplete",
            z.object({ accessToken: z.string(), budgetId: z.string().min(1) }),
          ),
        ).toEqual({ readable: false, reason: "incomplete" });
      const lines = logged(spy);
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        reason: "incomplete",
        fields: ["budgetId"],
      });
      expect(lines.join("")).not.toContain(secret);
    } finally {
      spy.mockRestore();
    }
  });

  it("reads an envelope holding a null, array, scalar or double-encoded root as unreadable", () => {
    const spy = spyLog();
    try {
      const roots = [null, ["x"], 42, JSON.stringify({ accessToken: secret })];
      for (const root of roots)
        expect(
          readEncryptedConfig(encryptJson(root), "test_root", tokenConfig),
        ).toMatchObject({ readable: false });
      const lines = logged(spy).filter((l) => l.includes("test_root"));
      expect(lines.length).toBeGreaterThan(0);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        event: "stored_config_unreadable",
        reason: "not-an-object",
      });
      expect(logged(spy).join("")).not.toContain(secret);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("decryptJson checks the config against its shape", () => {
  it("reads a refused config as stored and warns once", () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const partial = { accessToken: "tok" };
      expect(
        decryptJson(encryptJson(partial), "test_partial", tokenConfig),
      ).toEqual(partial);
      expect(
        decryptJson(encryptJson(partial), "test_partial", tokenConfig),
      ).toEqual(partial);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(logged.mock.calls[0]?.[0]))).toMatchObject({
        event: "stored_value_unexpected_shape",
        source: "test_partial",
        issues: [
          "budgetId: Invalid input: expected string, received undefined",
        ],
      });
    } finally {
      logged.mockRestore();
    }
  });
});
