/**
 * The migrator's schema step alone, as a child process in a scratch folder
 * (see install-before.ts). db-migrate.ts runs a whole migration when it is
 * loaded without VITEST set, so this sets it before loading it.
 */
type Migrator = typeof import("../../db-migrate");

process.env.VITEST = "true";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only after VITEST is set
const migrator = require("../../db-migrate") as Migrator;

migrator.migratePostgresSchema().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
