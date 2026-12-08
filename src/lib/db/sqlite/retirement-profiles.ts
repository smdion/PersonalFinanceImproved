// AUTO-GENERATED from ../pg/ by scripts/gen-sqlite-schema.ts — do not edit.
// Part of the Drizzle schema (SQLite) — see schema-pg.ts.

import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { decimalText } from "../sqlite-decimal";

import { people } from "./people";
import { budgetProfiles } from "./budget";

/**
 * Retirement Profiles: a thin parent like contribution/salary profiles; the assumptions stay
 * on `retirement_settings`' typed decimal columns (keyed by profile_id), not JSON. Each profile
 * is a complete world: no baseline, default, inheritance or read-time merge.
 */
export const retirementProfiles = sqliteTable(
  "retirement_profiles",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    name: text("name").notNull().unique(),
    description: text("description"),
    /**
     * Tax-law year this profile is priced under: `resolveTaxParams`'s base year (`onMissing:
     * "nearest"`). NULL = the latest enacted tax data ("Latest = current law" in the UI).
     */
    taxParamsYear: integer("tax_params_year"),
    /** The Retirement budget: a Budget Profile and its column, or a typed yearly amount, which
     *  wins over the profile's total (the profile still dates expense endings). A null part
     *  reads today's Budget: the active Budget Profile, its active column. */
    retirementBudgetProfileId: integer(
      "retirement_budget_profile_id",
    ).references(() => budgetProfiles.id, { onDelete: "set null" }),
    retirementBudgetColumn: integer("retirement_budget_column"),
    retirementBudgetAmount: decimalText("retirement_budget_amount"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("retirement_profiles_retirement_budget_profile_id_idx").on(
      table.retirementBudgetProfileId,
    ),
  ],
);

/**
 * Per-person retirement assumptions within a profile (only what the engine reads per person,
 * e.g. end_age). Every profile holds a row for every person (kept on profile create/duplicate,
 * person create/delete): with no baseline, a missing row is a missing retirement age.
 */
export const retirementProfilePeople = sqliteTable(
  "retirement_profile_people",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => retirementProfiles.id, { onDelete: "cascade" }),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    retirementAge: integer("retirement_age").notNull(),
    endAge: integer("end_age").notNull(),
    socialSecurityMonthly: decimalText("social_security_monthly"),
    /** PIA (monthly benefit at Full Retirement Age), entered by the user;
     *  the claiming-age optimizer computes from it. Opt-in and independent
     *  of socialSecurityMonthly: null until the household fills it in. */
    socialSecurityPia: decimalText("social_security_pia"),
    ssStartAge: integer("ss_start_age"),
    /** Rule of 55 override: true or null = the computed status; false = this person's employer
     *  plans are ineligible ("what if I'm not at a qualifying job"). Never forces eligibility on. */
    ruleOf55Override: integer("rule_of_55_override", { mode: "boolean" }),
    /** This person's yearly raise while working; the only copy. Null = none stored, warned. */
    salaryAnnualIncrease: decimalText("salary_annual_increase"),
  },
  (table) => [
    uniqueIndex("retirement_profile_people_profile_person_unq").on(
      table.profileId,
      table.personId,
    ),
    index("retirement_profile_people_profile_id_idx").on(table.profileId),
    index("retirement_profile_people_person_id_idx").on(table.personId),
  ],
);

/**
 * The Retirement budget's changes by year: a household row on its profile, the monthly budget
 * the projection spends from that year on, until the next change.
 */
export const retirementBudgetChanges = sqliteTable(
  "retirement_budget_changes",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => retirementProfiles.id, { onDelete: "cascade" }),
    projectionYear: integer("projection_year").notNull(),
    overrideMonthlyBudget: decimalText("override_monthly_budget").notNull(),
    notes: text("notes"),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
  },
  (table) => [
    uniqueIndex("retirement_budget_changes_profile_year_idx").on(
      table.profileId,
      table.projectionYear,
    ),
    index("retirement_budget_changes_profile_id_idx").on(table.profileId),
  ],
);
