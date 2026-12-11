/**
 * Seeds one tests/baseline household into the app's SQLite file (SQLITE_PATH, already migrated),
 * for page-vitals.ts: `tsx scripts/perf/page-vitals-seed.ts [household]` (default e2e-d, the
 * largest screens household). It refuses a file that already holds a person, so it never writes
 * to a real install. The same file then serves the demo-mode server the vitals run measures.
 */
import Module, { createRequire } from "node:module";

/** `server-only` throws outside Next's server build; the seed runs server code directly. */
function stubServerOnly() {
  const localRequire = createRequire(__filename);
  const id = localRequire.resolve("server-only");
  const stub = new Module(id);
  stub.loaded = true;
  localRequire.cache[id] = stub;
}
stubServerOnly();

const ADMIN = {
  user: {
    id: "perf",
    name: "Page vitals",
    email: "perf@local",
    role: "admin" as const,
    permissions: [],
  },
  expires: "2099-12-31T23:59:59.999Z",
};

async function main() {
  if (
    !process.env.SQLITE_PATH ||
    /^postgres/.test(process.env.DATABASE_URL ?? "")
  )
    throw new Error("page-vitals-seed: set SQLITE_PATH, and no DATABASE_URL");
  const key = process.argv[2] ?? "e2e-d";
  const [
    { db },
    { appRouter },
    trpc,
    scope,
    { HOUSEHOLDS },
    { seedHousehold },
  ] = await Promise.all([
    import("@/lib/db"),
    import("@/server/routers"),
    import("@/server/trpc"),
    import("@/server/data/request-scope"),
    import("../../tests/baseline/households"),
    import("../../tests/baseline/seed"),
  ]);
  const household = HOUSEHOLDS.find((h) => h.key === key);
  if (!household) throw new Error(`page-vitals-seed: no household ${key}`);
  const caller = trpc.createCallerFactory(appRouter)(
    trpc.internalCtx({
      db,
      session: ADMIN,
      demoSchema: null,
      reads: scope.createReadMemo(),
    }),
  );
  if ((await caller.people.list()).length > 0)
    throw new Error("page-vitals-seed: the database already holds people");
  await seedHousehold(caller, household);
  console.log(`seeded ${key}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : "failed");
    process.exit(1);
  },
);
