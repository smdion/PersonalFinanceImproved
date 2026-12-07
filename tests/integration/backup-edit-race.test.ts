/**
 * An edit run as a non-admin's restore or import opens its transaction is kept (SQLite).
 * The PostgreSQL race, with a concurrent writer, is in tests/routers/row-locks-postgres.test.ts.
 */
import "../routers/setup-mocks";
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { createTestCaller } from "../routers/setup-app";
import * as schema from "@/lib/db/schema";
import {
  createVersion,
  exportBackup,
  importBackup,
  restoreVersion,
} from "@/lib/db/backup/version-logic";

type Db = Awaited<ReturnType<typeof createTestCaller>>["rawDb"];

const notAdmin = { asAdmin: false, user: "Viewer" };
const serverUrl = (url: string) => ({ serverUrl: url, apiKey: "key" });

/** `db`, running `edit` once just before its first transaction opens. */
function editingAtTransaction(db: Db, edit: () => Promise<unknown>): Db {
  let pending = true;
  return new Proxy(db, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      if (key !== "transaction") return value.bind(target);
      return async (...args: unknown[]) => {
        if (pending) {
          pending = false;
          await edit();
        }
        return value.apply(target, args);
      };
    },
  });
}

describe("an edit made as a non-admin's restore or import begins (SQLite)", () => {
  it.each([
    ["restore", true],
    ["import", false],
  ])(
    "the %s reads today's rows inside its transaction and keeps the edit",
    async (_, restoring) => {
      const { rawDb: db, cleanup } = await createTestCaller();
      try {
        await db
          .insert(schema.apiConnections)
          .values({ service: "actual", config: serverUrl("before") });
        const version = await createVersion(db, {
          name: "before",
          type: "manual",
          createdBy: "test",
        });
        const backup = await exportBackup(db, { asAdmin: false });
        const raced = editingAtTransaction(db, () =>
          db
            .update(schema.apiConnections)
            .set({ config: serverUrl("edited") })
            .where(eq(schema.apiConnections.service, "actual")),
        );
        if (restoring) await restoreVersion(raced, version.id, notAdmin);
        else await importBackup(raced, backup, notAdmin);
        const [row] = await db.select().from(schema.apiConnections);
        expect(row!.config).toEqual(serverUrl("edited"));
      } finally {
        cleanup();
      }
    },
  );
});
