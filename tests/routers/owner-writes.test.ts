/** A save that names a person who isn't among the household's people, or a
 *  saved set's performance account that isn't among its accounts, is refused,
 *  naming the id; one the row already stores, sent back unchanged, is no new
 *  data. Foreign keys are switched off the SQLite way,
 *  as on a database without them, so the cases run on SQLite only. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  adminSession,
  createTestCallerFor,
  seedContributionAccount,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
  seedRetirementProfile,
  seedRetirementProfilePerson,
  seedSnapshot,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { contributionRouter } from "@/server/routers/contribution";
import { debtsRouter } from "@/server/routers/debts";
import { historicalRouter } from "@/server/routers/historical";
import { jobsProcedures } from "@/server/routers/jobs";
import { netWorthRouter } from "@/server/routers/net-worth";
import { performanceRouter } from "@/server/routers/performance";
import { retirementRouter } from "@/server/routers/retirement";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  debts: debtsRouter,
  historical: historicalRouter,
  ...jobsProcedures,
  netWorth: netWorthRouter,
  performance: performanceRouter,
  retirement: retirementRouter,
});

const REFUSAL = "The person chosen isn't among the household's people";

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
      ).rejects.toThrow(REFUSAL);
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
      ).rejects.toThrow(REFUSAL);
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
      ).rejects.toThrow(REFUSAL);
      const { accounts } =
        (await caller.netWorth.portfolioSnapshots.getLatest())!;
      await expect(
        caller.netWorth.portfolioSnapshots.updateAccount({
          id: accounts[0]!.id,
          ownerPersonId: 99,
        }),
      ).rejects.toThrow(REFUSAL);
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

  it("a new snapshot refuses a new row's owner not among the people, and keeps a carried one", () =>
    withoutForeignKeys(async (caller, db) => {
      const performanceAccountId = seedPerformanceAccount(db);
      seedSnapshot(db, "2025-01-15", [
        { performanceAccountId, amount: "1000", ownerPersonId: 99 },
      ]);
      const row = {
        institution: "Fidelity",
        taxType: "preTax" as const,
        accountType: "401k" as const,
        amount: "1100",
        performanceAccountId,
      };
      await expect(
        caller.netWorth.portfolioSnapshots.create({
          snapshotDate: "2025-02-15",
          accounts: [
            { ...row, ownerPersonId: 99 },
            { ...row, taxType: "taxFree", ownerPersonId: 98 },
          ],
        }),
      ).rejects.toThrow(`${REFUSAL}, so this snapshot isn't saved`);
      await expect(
        caller.netWorth.portfolioSnapshots.create({
          snapshotDate: "2025-02-15",
          accounts: [{ ...row, ownerPersonId: 99 }],
        }),
      ).resolves.toBeDefined();
    }));
});

describe.skipIf(ROUTERS_ON_POSTGRES)("person-id writes", () => {
  const debt = {
    name: "Car loan",
    kind: "auto_loan" as const,
    balance: "1000",
    balanceAsOf: "2026-01-01",
  };

  it("a debt's create and owner edit refuse a person not among the people", () =>
    withoutForeignKeys(async (caller) => {
      await expect(
        caller.debts.create({ ...debt, ownerPersonId: 99 }),
      ).rejects.toThrow(REFUSAL);
      const created = await caller.debts.create({
        ...debt,
        ownerPersonId: null,
      });
      await expect(
        caller.debts.update({ id: created!.id, ownerPersonId: 99 }),
      ).rejects.toThrow(REFUSAL);
    }));

  it("a debt keeps a stored person sent back unchanged", () =>
    withoutForeignKeys(async (caller, db) => {
      const [stored] = await db
        .insert(sqliteSchema.debts)
        .values({ ...debt, ownerPersonId: 99 })
        .returning();
      await expect(
        caller.debts.update({ id: stored!.id, ownerPersonId: 99, name: "Car" }),
      ).resolves.toEqual({ ok: true });
    }));

  it("a job's create and update refuse a person not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      const job = { employerName: "Acme", startDate: "2020-01-01" };
      await expect(
        caller.jobs.create({ ...job, personId: 99 }),
      ).rejects.toThrow(REFUSAL);
      const id = seedJob(db, 98);
      await expect(
        caller.jobs.update({ id, ...job, personId: 99 }),
      ).rejects.toThrow(REFUSAL);
      await expect(
        caller.jobs.update({ id, ...job, personId: 98 }),
      ).resolves.toMatchObject({ personId: 98, employerName: "Acme" });
    }));

  it("a contribution account's create and update refuse a person not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      const account = {
        accountType: "401k" as const,
        taxTreatment: "pre_tax" as const,
        employerMatchType: "none" as const,
        ownership: "individual" as const,
      };
      await expect(
        caller.contribution.accounts.create({ ...account, personId: 99 }),
      ).rejects.toThrow(REFUSAL);
      const id = seedContributionAccount(db, { personId: 98 });
      await expect(
        caller.contribution.accounts.update({ id, ...account, personId: 99 }),
      ).rejects.toThrow(REFUSAL);
      await expect(
        caller.contribution.accounts.update({ id, ...account, personId: 98 }),
      ).resolves.toMatchObject({ personId: 98 });
    }));

  it("a historical salary refuses a person not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      await expect(
        caller.historical.upsertSalary({ personId: 99, year: 2020, salary: 1 }),
      ).rejects.toThrow(REFUSAL);
      await db
        .insert(sqliteSchema.historicalSalaries)
        .values({ personId: 98, year: 2020, salary: "1.00", bonus: "0.00" });
      await expect(
        caller.historical.upsertSalary({ personId: 98, year: 2020, salary: 2 }),
      ).resolves.toMatchObject({ personId: 98, year: 2020 });
    }));

  it("retirement overrides and a profile's person row refuse a person not among the people", () =>
    withoutForeignKeys(async (caller, db) => {
      const year = { personId: 99, projectionYear: 2030 };
      await expect(
        caller.retirement.retirementSalaryOverrides.create({
          ...year,
          overrideSalary: "1000",
        }),
      ).rejects.toThrow(REFUSAL);
      const profileId = await seedRetirementProfile(db);
      const ages = { retirementAge: 65, endAge: 90 };
      await expect(
        caller.retirement.retirementProfilePeople.upsertPerson({
          profileId,
          personId: 99,
          ...ages,
        }),
      ).rejects.toThrow(REFUSAL);
      await seedRetirementProfilePerson(db, profileId, 98);
      await expect(
        caller.retirement.retirementProfilePeople.upsertPerson({
          profileId,
          personId: 98,
          ...ages,
        }),
      ).resolves.toMatchObject({ personId: 98, endAge: 90 });
    }));

  it("a retirement settings save refuses a person not among the people, and keeps a stored one", () =>
    withoutForeignKeys(async (caller, db) => {
      const settings = {
        retirementAge: 65,
        endAge: 95,
        returnAfterRetirement: "0.04",
        annualInflation: "0.03",
        salaryAnnualIncrease: "0.03",
      };
      await expect(
        caller.retirement.retirementSettings.upsert({
          ...settings,
          personId: 99,
        }),
      ).rejects.toThrow(
        `${REFUSAL}, so this retirement settings row isn't saved`,
      );
      const personId = await seedPerson(db);
      const profileId = await seedRetirementProfile(db);
      await caller.retirement.retirementSettings.upsert({
        ...settings,
        personId,
        profileId,
      });
      await db
        .delete(sqliteSchema.retirementProfilePeople)
        .where(eq(sqliteSchema.retirementProfilePeople.personId, personId));
      await db
        .delete(sqliteSchema.people)
        .where(eq(sqliteSchema.people.id, personId));
      await expect(
        caller.retirement.retirementSettings.upsert({
          ...settings,
          personId,
          profileId,
          retirementAge: 66,
        }),
      ).resolves.toMatchObject({ personId, retirementAge: 66 });
    }));

  it("a Brokerage saved set refuses an event's owner not among the people, and keeps a stored one", () =>
    withoutForeignKeys(async (caller, db) => {
      const event = (id: string, targetOwnerPersonId: number) => ({
        id,
        year: "2030",
        amount: "-1000",
        targetAccount: "brokerage",
        targetAccountName: "",
        targetOwnerName: "",
        targetOwnerPersonId,
        taxType: "",
        label: "Planned",
      });
      const save = (overrides: Record<string, unknown>[]) =>
        caller.retirement.projectionOverrides.save({
          overrideType: "brokerage",
          overrides,
        });
      await expect(save([event("a", 99)])).rejects.toThrow(
        `${REFUSAL}, so this Brokerage change isn't saved`,
      );
      expect(
        await caller.retirement.projectionOverrides.get({
          overrideType: "brokerage",
        }),
      ).toEqual([]);
      const personId = await seedPerson(db);
      await save([event("a", personId)]);
      await db
        .insert(sqliteSchema.projectionOverrides)
        .values({
          overrideType: "brokerage",
          overrides: [event("a", 98)],
          createdBy: "test",
        })
        .onConflictDoUpdate({
          target: sqliteSchema.projectionOverrides.overrideType,
          set: { overrides: [event("a", 98)] },
        });
      await expect(
        save([event("a", 98), event("b", personId)]),
      ).resolves.toBeDefined();
      await expect(save([event("a", 98), event("c", 99)])).rejects.toThrow(
        REFUSAL,
      );
    }));

  it("a Changes by year save refuses a lump sum's owner not among the people", () =>
    withoutForeignKeys(async (caller) => {
      const lumpSum = (targetOwnerPersonId: number) => ({
        amount: 1000,
        targetAccount: "brokerage",
        targetOwnerPersonId,
      });
      const save = (overrideType: "accumulation" | "decumulation") =>
        caller.retirement.projectionOverrides.save({
          overrideType,
          overrides: [{ year: 2030, lumpSums: [lumpSum(99)] }],
        });
      await expect(save("accumulation")).rejects.toThrow(
        `${REFUSAL}, so this lump sum isn't saved`,
      );
      await expect(save("decumulation")).rejects.toThrow(REFUSAL);
    }));

  it("a Brokerage save over a stored value that is not a list still saves", () =>
    withoutForeignKeys(async (caller, db) => {
      await db.insert(sqliteSchema.projectionOverrides).values({
        overrideType: "brokerage",
        overrides: { broken: true } as never,
        createdBy: "test",
      });
      await expect(
        caller.retirement.projectionOverrides.save({
          overrideType: "brokerage",
          overrides: [],
        }),
      ).resolves.toBeDefined();
    }));
});

describe.skipIf(ROUTERS_ON_POSTGRES)("saved set target accounts", () => {
  const ACCOUNT_REFUSAL =
    "The performance account chosen isn't among the household's accounts";
  const event = (id: string, targetPerformanceAccountId: number) => ({
    id,
    year: "2030",
    amount: "-1000",
    targetAccount: "brokerage",
    targetAccountName: "",
    targetOwnerName: "",
    targetPerformanceAccountId,
    taxType: "",
    label: "Planned",
  });

  it("a Brokerage saved set refuses an event's account not among the performance accounts, and keeps a stored one", () =>
    withoutForeignKeys(async (caller, db) => {
      const save = (overrides: Record<string, unknown>[]) =>
        caller.retirement.projectionOverrides.save({
          overrideType: "brokerage",
          overrides,
        });
      await expect(save([event("a", 77)])).rejects.toThrow(
        `${ACCOUNT_REFUSAL}, so this Brokerage change isn't saved`,
      );
      const accountId = seedPerformanceAccount(db);
      await save([event("a", accountId)]);
      await db
        .update(sqliteSchema.projectionOverrides)
        .set({ overrides: [event("a", 78)] })
        .where(eq(sqliteSchema.projectionOverrides.overrideType, "brokerage"));
      await expect(
        save([event("a", 78), event("b", accountId)]),
      ).resolves.toBeDefined();
      await expect(save([event("a", 78), event("c", 77)])).rejects.toThrow(
        ACCOUNT_REFUSAL,
      );
    }));

  it("a Changes by year save refuses a lump sum's account not among the performance accounts", () =>
    withoutForeignKeys(async (caller) => {
      const save = (overrideType: "accumulation" | "decumulation") =>
        caller.retirement.projectionOverrides.save({
          overrideType,
          overrides: [
            {
              year: 2030,
              lumpSums: [
                {
                  amount: 1000,
                  targetAccount: "brokerage",
                  targetPerformanceAccountId: 77,
                },
              ],
            },
          ],
        });
      await expect(save("accumulation")).rejects.toThrow(
        `${ACCOUNT_REFUSAL}, so this lump sum isn't saved`,
      );
      await expect(save("decumulation")).rejects.toThrow(ACCOUNT_REFUSAL);
    }));

  it("a save refuses a named lump sum without its account id key and takes a null id; a stored one still reads", () =>
    withoutForeignKeys(async (caller, db) => {
      const UNKEYED = "names an account without its id, so it isn't saved";
      const lumpSum = {
        amount: 1000,
        targetAccount: "brokerage",
        targetAccountName: "Old IRA",
      };
      const yearSet = (ids: Record<string, unknown>) => [
        { year: 2030, lumpSums: [{ ...lumpSum, ...ids }] },
      ];
      for (const overrideType of ["accumulation", "decumulation"] as const) {
        const save = (overrides: Record<string, unknown>[]) =>
          caller.retirement.projectionOverrides.save({
            overrideType,
            overrides,
          });
        await expect(save(yearSet({}))).rejects.toThrow(UNKEYED);
        await expect(
          save(yearSet({ targetPerformanceAccountId: null })),
        ).resolves.toBeDefined();
      }
      const named = {
        ...event("a", 0),
        targetAccountName: "Old IRA",
        targetPerformanceAccountId: undefined,
      };
      const saveEvents = (overrides: Record<string, unknown>[]) =>
        caller.retirement.projectionOverrides.save({
          overrideType: "brokerage",
          overrides,
        });
      await expect(saveEvents([named])).rejects.toThrow(UNKEYED);
      await expect(
        saveEvents([{ ...named, targetPerformanceAccountId: null }]),
      ).resolves.toBeDefined();
      await expect(
        saveEvents([{ ...named, targetAccountName: "" }]),
      ).resolves.toBeDefined();
      await db
        .update(sqliteSchema.projectionOverrides)
        .set({ overrides: yearSet({}) })
        .where(
          eq(sqliteSchema.projectionOverrides.overrideType, "accumulation"),
        );
      await expect(
        caller.retirement.projectionOverrides.get({
          overrideType: "accumulation",
        }),
      ).resolves.toMatchObject([{ year: 2030, lumpSums: [lumpSum] }]);
    }));
});
