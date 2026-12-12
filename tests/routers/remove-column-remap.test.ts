/**
 * Removing a budget column moves every stored column setting that belongs to
 * that profile, so each keeps pointing at the column it named: the budget app
 * connections' linked column (YNAB and Actual alike), the budget page's
 * column, the emergency fund's and each Retirement Profile's Retirement
 * budget column.
 */
import "./setup-mocks";
import { describe, it, expect } from "vitest";
import {
  createTestCallerFor,
  seedStandardDataset,
  seedBudgetProfile,
  adminSession,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import {
  SK_BUDGET_ACTIVE_COLUMN,
  SK_EFUND_BUDGET_COLUMN,
} from "@/lib/constants/settings-keys";
import { budgetRouter } from "@/server/routers/budget";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
});

type Harness = Awaited<ReturnType<typeof createTestCaller>>;

async function withProfile<T>(
  run: (ctx: {
    caller: Harness["caller"];
    sqlite: Harness["sqlite"];
    profileId: number;
    otherId: number;
    setting: (key: string) => unknown;
    linkedColumn: (service: string) => number | null;
  }) => Promise<T>,
): Promise<T> {
  const { caller, db, sqlite, cleanup } = await createTestCaller(adminSession);
  try {
    const seed = seedStandardDataset(db);
    sqlite.exec(
      `UPDATE budget_profiles SET column_labels = '["A","B","C","D"]' WHERE id = ${seed.profileId};
       UPDATE budget_items SET amounts = '[1,2,3,4]' WHERE profile_id = ${seed.profileId}`,
    );
    const otherId = await seedBudgetProfile(db, "Other", false);
    return await run({
      caller,
      sqlite,
      profileId: seed.profileId,
      otherId,
      setting: (key) => {
        const row = sqlite
          .prepare("SELECT value FROM app_settings WHERE key = ?")
          .get(key) as { value: string } | undefined;
        return row === undefined ? undefined : JSON.parse(row.value);
      },
      linkedColumn: (service) =>
        (
          sqlite
            .prepare(
              "SELECT linked_column_index AS c FROM api_connections WHERE service = ?",
            )
            .get(service) as { c: number | null }
        ).c,
    });
  } finally {
    cleanup();
  }
}

describe.each(["ynab", "actual"] as const)(
  "removeColumn moves the %s connection's linked column",
  (service) => {
    const connect = (
      sqlite: Harness["sqlite"],
      linked: number | null,
      column: number | null,
    ) =>
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${linked}, ${column})`,
      );

    it("one past the removed column moves back one", async () => {
      await withProfile(async ({ caller, sqlite, profileId, linkedColumn }) => {
        connect(sqlite, profileId, 3);
        await caller.budget.removeColumn({ colIndex: 1 });
        expect(linkedColumn(service)).toBe(2);
      });
    });

    it("a column before the removed one, or the removed one itself, keeps its index", async () => {
      await withProfile(async ({ caller, sqlite, profileId, linkedColumn }) => {
        connect(sqlite, profileId, 0);
        await caller.budget.removeColumn({ colIndex: 1 });
        expect(linkedColumn(service)).toBe(0);
      });
      await withProfile(async ({ caller, sqlite, profileId, linkedColumn }) => {
        connect(sqlite, profileId, 1);
        await caller.budget.removeColumn({ colIndex: 1 });
        expect(linkedColumn(service)).toBe(1);
      });
    });

    it("removing the last column leaves the last remaining one", async () => {
      await withProfile(async ({ caller, sqlite, profileId, linkedColumn }) => {
        connect(sqlite, profileId, 3);
        await caller.budget.removeColumn({ colIndex: 3 });
        expect(linkedColumn(service)).toBe(2);
      });
    });

    it("an unlinked connection moves with the active profile", async () => {
      await withProfile(async ({ caller, sqlite, linkedColumn }) => {
        connect(sqlite, null, 2);
        await caller.budget.removeColumn({ colIndex: 0 });
        expect(linkedColumn(service)).toBe(1);
      });
    });

    it("a link naming a deleted profile moves with the active profile", async () => {
      await withProfile(async ({ caller, sqlite, linkedColumn }) => {
        connect(sqlite, 9999, 3);
        await caller.budget.removeColumn({ colIndex: 0 });
        expect(linkedColumn(service)).toBe(2);
      });
    });

    it("a connection linked to another profile stays", async () => {
      await withProfile(
        async ({ caller, sqlite, otherId, profileId, linkedColumn }) => {
          connect(sqlite, otherId, 3);
          await caller.budget.removeColumn({
            colIndex: 0,
            profileId,
          });
          expect(linkedColumn(service)).toBe(3);
        },
      );
    });

    it("a connection with no column chosen stays unset", async () => {
      await withProfile(async ({ caller, sqlite, profileId, linkedColumn }) => {
        connect(sqlite, profileId, null);
        await caller.budget.removeColumn({ colIndex: 0 });
        expect(linkedColumn(service)).toBeNull();
      });
    });
  },
);

describe("removeColumn moves the active profile's column settings", () => {
  const put = (sqlite: Harness["sqlite"], key: string, value: string) =>
    sqlite.exec(
      `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${key}', '${value}')`,
    );

  it("the budget page's and the emergency fund's columns", async () => {
    await withProfile(async ({ caller, sqlite, setting }) => {
      put(sqlite, SK_BUDGET_ACTIVE_COLUMN, "3");
      put(sqlite, SK_EFUND_BUDGET_COLUMN, "2");
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(setting(SK_BUDGET_ACTIVE_COLUMN)).toBe(2);
      expect(setting(SK_EFUND_BUDGET_COLUMN)).toBe(1);
    });
  });

  it("a stored digit string moves and is written back as a number", async () => {
    await withProfile(async ({ caller, sqlite, setting }) => {
      put(sqlite, SK_BUDGET_ACTIVE_COLUMN, '"3"');
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(setting(SK_BUDGET_ACTIVE_COLUMN)).toBe(2);
    });
  });

  it("a column before the removed one, none chosen (-1) and an absent setting stay", async () => {
    await withProfile(async ({ caller, sqlite, setting }) => {
      put(sqlite, SK_BUDGET_ACTIVE_COLUMN, "0");
      put(sqlite, SK_EFUND_BUDGET_COLUMN, "-1");
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(setting(SK_BUDGET_ACTIVE_COLUMN)).toBe(0);
      expect(setting(SK_EFUND_BUDGET_COLUMN)).toBe(-1);
    });
  });

  it("a profile that is not active leaves them", async () => {
    await withProfile(async ({ caller, sqlite, otherId, setting }) => {
      put(sqlite, SK_BUDGET_ACTIVE_COLUMN, "3");
      put(sqlite, SK_EFUND_BUDGET_COLUMN, "3");
      sqlite.exec(
        `UPDATE budget_profiles SET column_labels = '["A","B","C","D"]' WHERE id = ${otherId}`,
      );
      await caller.budget.removeColumn({ colIndex: 1, profileId: otherId });
      expect(setting(SK_BUDGET_ACTIVE_COLUMN)).toBe(3);
      expect(setting(SK_EFUND_BUDGET_COLUMN)).toBe(3);
    });
  });
});

describe("removeColumn moves a saved relocation scenario's columns", () => {
  const save = (sqlite: Harness["sqlite"], params: unknown) =>
    sqlite
      .prepare(
        "INSERT INTO relocation_scenarios (name, params) VALUES ('Invented move', ?)",
      )
      .run(JSON.stringify(params)).lastInsertRowid;
  const params = (sqlite: Harness["sqlite"], id: number | bigint): unknown =>
    JSON.parse(
      (
        sqlite
          .prepare("SELECT params FROM relocation_scenarios WHERE id = ?")
          .get(id) as { params: string }
      ).params,
    );

  it("each column that names the edited profile, and only those", async () => {
    await withProfile(async ({ caller, sqlite, profileId, otherId }) => {
      const id = save(sqlite, {
        currentProfileId: profileId,
        currentBudgetColumn: 3,
        currentExpenseOverride: null,
        relocationProfileId: otherId,
        relocationBudgetColumn: 3,
        relocationExpenseOverride: null,
        yearAdjustments: [
          { year: 2030, monthlyExpenses: 0, budget: { profileId, column: 2 } },
          { year: 2031, monthlyExpenses: 0, budget: { profileId, column: 0 } },
          {
            year: 2032,
            monthlyExpenses: 0,
            budget: { profileId: otherId, column: 2 },
          },
          { year: 2033, monthlyExpenses: 1500 },
        ],
        largePurchases: [],
        currentContributionProfileId: null,
        relocationContributionProfileId: null,
      });
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(params(sqlite, id)).toEqual({
        currentProfileId: profileId,
        currentBudgetColumn: 2,
        currentExpenseOverride: null,
        relocationProfileId: otherId,
        relocationBudgetColumn: 3,
        relocationExpenseOverride: null,
        yearAdjustments: [
          { year: 2030, monthlyExpenses: 0, budget: { profileId, column: 1 } },
          { year: 2031, monthlyExpenses: 0, budget: { profileId, column: 0 } },
          {
            year: 2032,
            monthlyExpenses: 0,
            budget: { profileId: otherId, column: 2 },
          },
          { year: 2033, monthlyExpenses: 1500 },
        ],
        largePurchases: [],
        currentContributionProfileId: null,
        relocationContributionProfileId: null,
      });
    });
  });

  it("an older or unreadable scenario stays as stored, and the removal still runs", async () => {
    await withProfile(async ({ caller, sqlite, profileId, setting }) => {
      const older = save(sqlite, {
        relocationProfileId: profileId,
        relocationBudgetColumn: "x",
        yearAdjustments: "not a list",
      });
      const notAnObject = save(sqlite, [1, 2]);
      sqlite.exec(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_BUDGET_ACTIVE_COLUMN}', '3')`,
      );
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(params(sqlite, older)).toEqual({
        relocationProfileId: profileId,
        relocationBudgetColumn: "x",
        yearAdjustments: "not a list",
      });
      expect(params(sqlite, notAnObject)).toEqual([1, 2]);
      expect(setting(SK_BUDGET_ACTIVE_COLUMN)).toBe(2);
    });
  });
});

describe("removeColumn moves each Retirement Profile's Retirement budget column", () => {
  /** A Retirement Profile whose Retirement budget names `budgetProfile` (null
   *  reads the active one) at `column`; returns its id. */
  const retire = (
    sqlite: Harness["sqlite"],
    name: string,
    budgetProfile: number | null,
    column: number | null,
  ) =>
    Number(
      sqlite
        .prepare(
          "INSERT INTO retirement_profiles (name, retirement_budget_profile_id, retirement_budget_column) VALUES (?, ?, ?)",
        )
        .run(name, budgetProfile, column).lastInsertRowid,
    );
  const columnOf = (sqlite: Harness["sqlite"], id: number) =>
    (
      sqlite
        .prepare(
          "SELECT retirement_budget_column AS c FROM retirement_profiles WHERE id = ?",
        )
        .get(id) as { c: number | null }
    ).c;

  it("when its Budget Profile is the one edited", async () => {
    await withProfile(async ({ caller, sqlite, profileId }) => {
      const id = retire(sqlite, "Invented A", profileId, 3);
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(columnOf(sqlite, id)).toBe(2);
    });
  });

  it("not when it names another profile, though the edited one is active", async () => {
    await withProfile(async ({ caller, sqlite, otherId }) => {
      const id = retire(sqlite, "Invented B", otherId, 3);
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(columnOf(sqlite, id)).toBe(3);
    });
  });

  it("when it names none and the edited one is active; an unset column stays unset", async () => {
    await withProfile(async ({ caller, sqlite }) => {
      const id = retire(sqlite, "Invented C", null, 3);
      const unset = retire(sqlite, "Invented D", null, null);
      await caller.budget.removeColumn({ colIndex: 1 });
      expect(columnOf(sqlite, id)).toBe(2);
      expect(columnOf(sqlite, unset)).toBeNull();
    });
  });

  // Only a database without foreign-key checks holds such a pick.
  it.skipIf(ROUTERS_ON_POSTGRES)(
    "not when it names a deleted profile: the projection reads no column then",
    async () => {
      await withProfile(async ({ caller, sqlite }) => {
        sqlite.pragma("foreign_keys = OFF");
        const id = retire(sqlite, "Invented E", 9999, 3);
        sqlite.pragma("foreign_keys = ON");
        await caller.budget.removeColumn({ colIndex: 1 });
        expect(columnOf(sqlite, id)).toBe(3);
      });
    },
  );
});
