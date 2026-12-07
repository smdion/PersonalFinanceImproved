// Create, duplicate, delete and make active for Contribution, Salary and
// Retirement Profiles, each kind keeping its router's own rules. Permission
// checks stay in each router's procedure type.
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import {
  duplicateRetirementProfile,
  sourceNotFound,
  type DuplicateInput,
  type RetirementProfile,
} from "@/server/services/profiles/duplicate-retirement-profile";
import {
  canDeleteContributionProfile,
  canDeleteRetirementProfile,
  canDeleteSalaryProfile,
} from "@/lib/pure/household/profiles";
import type { SalaryEntryMap } from "@/lib/pure/household/compensation";
import { resolveRetirementProfileIdFrom } from "@/lib/pure/household/retirement-profile";
import {
  PROFILE_TABLE,
  assertNoPlanUses,
} from "@/server/services/profiles/plans";
import { upsertSetting } from "@/server/data/settings";
import {
  ACTIVE_SETTING_KEY,
  activeProfileIdFrom,
} from "@/server/data/active-profile";
import { refuseEntriesWithoutJobs } from "@/server/services/profiles/salary-entry-writes";
import { firstRow } from "@/lib/utils/first-row";
import { readContributionActiveFields } from "@/lib/db/stored-active-fields";
import {
  checkSalaryEntries,
  withUnreadableEntries,
} from "@/lib/db/stored-salary-entries";
import type { Ack } from "@/lib/http/probe-result";

export type LifecycleKind = "contribution" | "salary" | "retirement";

type ContributionProfile = typeof schema.contributionProfiles.$inferSelect;
type SalaryProfile = typeof schema.salaryProfiles.$inferSelect;
type ContributionActiveFields = ContributionProfile["contributionActiveFields"];

const CAN_DELETE = {
  contribution: canDeleteContributionProfile,
  salary: canDeleteSalaryProfile,
  retirement: canDeleteRetirementProfile,
} as const;

type ActiveSettingRow = typeof schema.appSettings.$inferSelect;

/** The active profile a delete must refuse. */
const ACTIVE_FOR_DELETE: Record<
  LifecycleKind,
  (settingRows: ActiveSettingRow[], profiles: { id: number }[]) => number | null
> = {
  contribution: (rows) => activeProfileIdFrom(rows, "contribution"),
  salary: (rows) => activeProfileIdFrom(rows, "salary"),
  // Resolved: unset or stale means the lowest id, the one the engine reads.
  retirement: (rows, profiles) =>
    resolveRetirementProfileIdFrom(rows, profiles),
};

/** Remove a profile's rows, once every guard has passed. */
const DELETE_ROWS: Record<
  LifecycleKind,
  (db: Db, id: number) => Promise<void>
> = {
  contribution: async (db, id) => {
    await db
      .delete(schema.contributionProfiles)
      .where(eq(schema.contributionProfiles.id, id));
  },
  salary: async (db, id) => {
    await db
      .delete(schema.salaryProfiles)
      .where(eq(schema.salaryProfiles.id, id));
  },
  // Child rows explicitly, not by ON DELETE cascade: SQLite installs
  // whose profile_id came from ALTER TABLE ADD COLUMN have no cascade.
  retirement: async (db, id) => {
    await db.transaction(async (tx) => {
      await tx
        .delete(schema.retirementProfilePeople)
        .where(eq(schema.retirementProfilePeople.profileId, id));
      await tx
        .delete(schema.retirementSettings)
        .where(eq(schema.retirementSettings.profileId, id));
      await tx
        .delete(schema.retirementBudgetChanges)
        .where(eq(schema.retirementBudgetChanges.profileId, id));
      await tx
        .delete(schema.retirementProfiles)
        .where(eq(schema.retirementProfiles.id, id));
    });
  },
};

// ── create ──

type NewProfile = { name: string; description?: string };

export function createProfile(
  db: Db,
  kind: "contribution",
  input: NewProfile & { contributionActiveFields: ContributionActiveFields },
): Promise<ContributionProfile>;
export function createProfile(
  db: Db,
  kind: "salary",
  input: NewProfile & { salaries?: SalaryEntryMap },
): Promise<SalaryProfile>;
/** Add a profile holding exactly what it was given (Salary: no entries when
 *  none are given, never copied from another profile). */
export async function createProfile(
  db: Db,
  kind: "contribution" | "salary",
  input: NewProfile & {
    contributionActiveFields?: ContributionActiveFields;
    salaries?: SalaryEntryMap;
  },
): Promise<ContributionProfile | SalaryProfile> {
  if (kind === "contribution") {
    const rows = await db
      .insert(schema.contributionProfiles)
      .values({
        name: input.name,
        description: input.description ?? null,
        contributionActiveFields: input.contributionActiveFields,
      })
      .returning();
    return rows[0]!;
  }
  const salaries = input.salaries ?? {};
  return db.transaction(async (tx) => {
    await refuseEntriesWithoutJobs(tx, Object.keys(salaries));
    const rows = await tx
      .insert(schema.salaryProfiles)
      .values({
        name: input.name,
        description: input.description ?? null,
        salaries,
      })
      .returning();
    return rows[0]!;
  });
}

// ── duplicate ──

export function duplicateProfile(
  db: Db,
  kind: "contribution",
  input: DuplicateInput,
  checkCopy: (fields: ContributionActiveFields) => Promise<void>,
): Promise<ContributionProfile>;
export function duplicateProfile(
  db: Db,
  kind: "salary",
  input: DuplicateInput,
): Promise<SalaryProfile>;
export function duplicateProfile(
  db: Db,
  kind: "retirement",
  input: DuplicateInput & { description?: string },
): Promise<RetirementProfile>;
/** Add a new, inactive profile copied from another: Contribution verbatim
 *  (after `checkCopy`), Salary with every entry's extra-paycheck routing
 *  cleared, Retirement with each person's rows. */
export async function duplicateProfile(
  db: Db,
  kind: LifecycleKind,
  input: DuplicateInput & { description?: string },
  checkCopy?: (fields: ContributionActiveFields) => Promise<void>,
): Promise<ContributionProfile | SalaryProfile | RetirementProfile> {
  if (kind === "retirement") return duplicateRetirementProfile(db, input);
  if (kind === "contribution") {
    const source = await db
      .select()
      .from(schema.contributionProfiles)
      .where(eq(schema.contributionProfiles.id, input.sourceProfileId))
      .then(firstRow);
    if (!source) throw sourceNotFound();
    const read = readContributionActiveFields(
      source.contributionActiveFields,
      source.id,
    );
    if (read.unreadable.root) throw uncopiable("contributions", source.name);

    const contributionActiveFields = source.contributionActiveFields;
    await checkCopy?.(contributionActiveFields);

    const rows = await db
      .insert(schema.contributionProfiles)
      .values({
        name: input.name,
        description: source.description,
        contributionActiveFields,
      })
      .returning();
    return rows[0]!;
  }

  return db.transaction(async (tx) => {
    const source = await tx
      .select()
      .from(schema.salaryProfiles)
      .where(eq(schema.salaryProfiles.id, input.sourceProfileId))
      .then(firstRow);
    if (!source) throw sourceNotFound();

    const read = checkSalaryEntries(source);
    if (read.unreadable.root) throw uncopiable("salaries", source.name);
    const salaries = withUnreadableEntries(
      read.unreadable,
      Object.fromEntries(
        Object.entries(read.salaries).map(([jobId, entry]) => [
          jobId,
          { ...entry, extraPaycheckRouting: null },
        ]),
      ),
    );
    await refuseEntriesWithoutJobs(tx, Object.keys(salaries));

    const rows = await tx
      .insert(schema.salaryProfiles)
      .values({
        name: input.name,
        description: source.description,
        salaries,
      })
      .returning();
    return rows[0]!;
  });
}

/** One copy rule for both kinds: a copy of a root this version can't read would hold
 *  none, so the duplicate is refused, naming the profile. */
function uncopiable(
  what: "contributions" | "salaries",
  name: string,
): TRPCError {
  const kind = what === "salaries" ? "Salary" : "Contribution";
  return new TRPCError({
    code: "BAD_REQUEST",
    message: `The saved ${what} in ${kind} Profile "${name}" can't be read by this version of Ledgr, so it can't be copied. Update Ledgr, or enter them again.`,
  });
}

// ── delete ──

/** Refused, in this order: the last profile, the active one, one that
 *  doesn't exist, one a Plan uses (Plan columns are ON DELETE set null). */
export async function deleteProfile(
  db: Db,
  kind: LifecycleKind,
  id: number,
): Promise<Ack> {
  const activeSettingRows = await db
    .select()
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, ACTIVE_SETTING_KEY[kind]));

  const table = PROFILE_TABLE[kind];
  const allProfiles = await db.select({ id: table.id }).from(table);
  const activeId = ACTIVE_FOR_DELETE[kind](activeSettingRows, allProfiles);

  const deleteCheck = CAN_DELETE[kind](activeId, id, allProfiles.length);
  if (!deleteCheck.allowed)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: deleteCheck.reason ?? "This profile can't be deleted.",
    });

  if (!allProfiles.some((p) => p.id === id))
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Profile not found",
    });

  await assertNoPlanUses(db, kind, id);

  await DELETE_ROWS[kind](db, id);
  return { ok: true };
}

// ── make active ──

/** Make a profile the active one; `null` deletes the setting's row (its
 *  value is NOT NULL), leaving no active profile. */
export async function setActiveProfile(
  db: Db,
  kind: "contribution" | "salary",
  id: number | null,
): Promise<Ack> {
  const key = ACTIVE_SETTING_KEY[kind];
  if (id === null) {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
    return { ok: true };
  }

  const table = PROFILE_TABLE[kind];
  const [profile] = await db
    .select({ id: table.id })
    .from(table)
    .where(eq(table.id, id));
  if (!profile)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Profile not found",
    });

  await upsertSetting(db, key, id);
  return { ok: true };
}
