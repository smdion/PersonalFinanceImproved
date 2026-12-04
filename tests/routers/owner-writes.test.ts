/** A save that names an owner who isn't among the household's people is
 *  refused, naming the owner; an owner the row already stores, sent back
 *  unchanged, is no new data. Foreign keys are switched off the SQLite way,
 *  as on a database without them, so the cases run on SQLite only. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import {
  adminSession,
  createTestCaller,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";

const refusal = (id: number) =>
  `Person ${id} isn't among the household's people`;

const account = {
  institution: "Fidelity",
  accountType: "401k" as const,
  ownershipType: "individual" as const,
  parentCategory: "Retirement" as const,
};

async function withoutForeignKeys(
  run: (
    caller: Awaited<ReturnType<typeof createTestCaller>>["caller"],
    db: Awaited<ReturnType<typeof createTestCaller>>["db"],
  ) => Promise<void>,
) {
  const { caller, db, sqlite, cleanup } = await createTestCaller(adminSession);
  try {
    sqlite.pragma("foreign_keys = OFF");
    await run(caller, db);
  } finally {
    cleanup();
  }
}

describe.skipIf(ROUTERS_ON_POSTGRES)("owner writes", () => {
  it("performance account create refuses an owner not among the people", () =>
    withoutForeignKeys(async (caller) => {
      await expect(
        caller.performance.performanceAccounts.create({
          ...account,
          ownerPersonId: 99,
        }),
      ).rejects.toThrow(refusal(99));
    }));

  it("performance account update refuses a new owner not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      const id = seedPerformanceAccount(db, { ownerPersonId: null });
      await expect(
        caller.performance.performanceAccounts.update({
          id,
          ...account,
          ownerPersonId: 99,
        }),
      ).rejects.toThrow(refusal(99));
    }));

  it("performance account update keeps a stored owner sent back unchanged", () =>
    withoutForeignKeys(async (caller, db) => {
      const id = seedPerformanceAccount(db, { ownerPersonId: 99 });
      const saved = await caller.performance.performanceAccounts.update({
        id,
        ...account,
        label: "Renamed",
        ownerPersonId: 99,
      });
      expect(saved).toMatchObject({ ownerPersonId: 99, label: "Renamed" });
    }));

  it("a snapshot row's create and owner edit refuse an owner not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      const performanceAccountId = seedPerformanceAccount(db);
      const snapshotId = seedSnapshot(db, "2025-01-15", [
        { performanceAccountId, amount: "1000" },
      ]);
      await expect(
        caller.netWorth.portfolioSnapshots.createAccount({
          snapshotId,
          institution: "Fidelity",
          taxType: "preTax",
          amount: "500",
          accountType: "401k",
          ownerPersonId: 99,
        }),
      ).rejects.toThrow(refusal(99));
      const { accounts } =
        (await caller.netWorth.portfolioSnapshots.getLatest())!;
      await expect(
        caller.netWorth.portfolioSnapshots.updateAccount({
          id: accounts[0]!.id,
          ownerPersonId: 99,
        }),
      ).rejects.toThrow(refusal(99));
    }));

  it("a snapshot row keeps a stored owner sent back unchanged", () =>
    withoutForeignKeys(async (caller, db) => {
      const performanceAccountId = seedPerformanceAccount(db);
      seedSnapshot(db, "2025-01-15", [
        { performanceAccountId, amount: "1000", ownerPersonId: 99 },
      ]);
      const { accounts } =
        (await caller.netWorth.portfolioSnapshots.getLatest())!;
      await expect(
        caller.netWorth.portfolioSnapshots.updateAccount({
          id: accounts[0]!.id,
          ownerPersonId: 99,
          label: "Renamed",
        }),
      ).resolves.toEqual({ amountEdited: false });
    }));
});
