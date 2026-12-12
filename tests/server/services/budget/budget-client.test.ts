import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Db } from "@/lib/db";

const m = vi.hoisted(() => ({
  active: "none" as string,
  client: null as object | null,
  profile: undefined as object | undefined,
  credentials: "none" as string,
}));

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: async () => m.active,
  getClientForService: async () => m.client,
}));
vi.mock("@/lib/db/stored-credentials", () => ({
  readStoredCredentials: async () => ({ status: m.credentials }),
}));
vi.mock("@/server/data/budget-profiles", () => ({
  resolveTargetBudgetProfile: async () => m.profile,
}));
vi.mock("@/server/data/budget-profile-lock", () => ({
  lockedTargetBudgetProfile: async () => m.profile,
}));

import {
  requireActiveBudgetApi,
  requireBudgetClient,
  requireBudgetProfile,
} from "@/server/services/budget/budget-client";
import {
  noBudgetAppRefusal,
  noConnectionRefusal,
  unreadableCredentialsNote,
  type CanTake,
} from "@/lib/config/display-labels";

const db = {} as Db;
const admin: CanTake = () => true;
const asAdmin = { db, scope: { can: admin } };

beforeEach(() => {
  m.active = "none";
  m.client = null;
  m.profile = undefined;
  m.credentials = "none";
});

describe("requireActiveBudgetApi", () => {
  it("refuses when no budget API is active", async () => {
    await expect(requireActiveBudgetApi(asAdmin)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: noBudgetAppRefusal(admin),
    });
  });

  it("returns the active service", async () => {
    m.active = "ynab";
    expect(await requireActiveBudgetApi(asAdmin)).toBe("ynab");
  });
});

describe("requireBudgetClient", () => {
  it("refuses when no budget API is active", async () => {
    m.client = {};
    await expect(requireBudgetClient(asAdmin)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: noBudgetAppRefusal(admin),
    });
  });

  it("refuses a missing client with one message for every caller", async () => {
    m.active = "actual";
    await expect(requireBudgetClient(asAdmin)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: noConnectionRefusal("actual", admin),
    });
  });

  it("names saved credentials it can't read", async () => {
    m.active = "ynab";
    m.credentials = "unreadable";
    await expect(requireBudgetClient(asAdmin)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: unreadableCredentialsNote("YNAB credentials", admin),
    });
  });

  it("returns the service and its client", async () => {
    const client = { name: "c" };
    m.active = "actual";
    m.client = client;
    expect(await requireBudgetClient(asAdmin)).toEqual({
      service: "actual",
      client,
    });
  });
});

describe("requireBudgetProfile", () => {
  it("refuses when there is no target profile", async () => {
    await expect(requireBudgetProfile(db, 3)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "No active profile",
    });
  });

  it("returns the target profile", async () => {
    m.profile = { id: 3 };
    expect(await requireBudgetProfile(db, 3)).toEqual({ id: 3 });
  });
});
