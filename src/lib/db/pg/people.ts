// Part of the Drizzle schema (PostgreSQL) — see schema-pg.ts.

import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  date,
  uniqueIndex,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ────────────────────────────────────────────────────────────────────────────
// 1. People & Jobs
// ────────────────────────────────────────────────────────────────────────────

export const people = pgTable(
  "people",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    dateOfBirth: date("date_of_birth").notNull(),
    isPrimaryUser: boolean("is_primary_user").notNull().default(false),
    /** Their spouse on the joint return, on both rows (one writer keeps it mutual; a one-sided
     *  link reads as none). Null = none stored: `spousePair` takes a joint return of exactly two
     *  people. SET NULL: deleting a spouse unlinks the other. */
    spousePersonId: integer("spouse_person_id").references(
      (): AnyPgColumn => people.id,
      { onDelete: "set null" },
    ),
    /** Whether they're enrolled in Medicare Part D, once 65. On for every row saved before
     *  tag 0032. */
    medicarePartD: boolean("medicare_part_d").notNull().default(true),
  },
  (table) => [index("people_spouse_person_id_idx").on(table.spousePersonId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    employerName: text("employer_name").notNull(),
    title: text("title"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    /** A permanent placeholder job that Salary Profiles use for what-if scenarios, never a real
     *  one: endDate is always null, but "active job" lookups skip it (findActiveJob /
     *  filterActiveJobs in lib/pure/household/profiles.ts). */
    isSpeculative: boolean("is_speculative").notNull().default(false),
  },
  (table) => [
    index("jobs_person_id_idx").on(table.personId),
    index("jobs_is_speculative_idx").on(table.isSpeculative),
    // Exactly one speculative job per person — a DB-enforced invariant, not
    // just an app convention.
    uniqueIndex("jobs_one_speculative_per_person_idx")
      .on(table.personId)
      .where(sql`${table.isSpeculative} = true`),
  ],
);
