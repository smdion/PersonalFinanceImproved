import { describe, it, expect } from "vitest";
import { childFailure } from "../helpers/child-failure";

describe("childFailure", () => {
  const result = {
    status: 1,
    stderr:
      "Error: relation does not exist\n    at run (/x/node_modules/tsx/dist/register-AbC.cjs:21:9)\n    at node:internal/main:1:1\ncode: 42P01",
    stdout: "migrating",
  };

  it("keeps the label, status and the child's error text", () => {
    const message = childFailure("db-migrate.ts", result).message;
    expect(message).toContain("db-migrate.ts exited 1:");
    expect(message).toContain("Error: relation does not exist");
    expect(message).toContain("code: 42P01");
    expect(message).toContain("migrating");
  });

  it("leaves no stack frame line for vitest to read", () => {
    const message = childFailure("db-migrate.ts", result).message;
    expect(message).not.toMatch(/^\s*at\s/m);
    expect(message).not.toContain("register-AbC.cjs");
  });

  it("names a missing status", () => {
    const failure = childFailure("db-migrate.ts", { ...result, status: null });
    expect(failure.message).toContain("exited null:");
  });
});
