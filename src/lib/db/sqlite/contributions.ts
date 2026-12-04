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

import type {
  TaxTreatment,
  MatchTaxTreatment,
  EmployerMatchType,
  HsaCoverageType,
  AccountOwnership,
} from "@/lib/config/enum-values";
import type { TaxDataOrigin } from "../migrate/reference-reconcile-core";
import { jobs, people } from "./people";
import { performanceAccounts } from "./performance";

// ────────────────────────────────────────────────────────────────────────────
// 2. Contributions & Paycheck
// ────────────────────────────────────────────────────────────────────────────

export const contributionAccounts = sqliteTable(
  "contribution_accounts",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    jobId: integer("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    personId: integer("person_id").references(() => people.id, {
      onDelete: "restrict",
    }),
    accountType: text("account_type").notNull(),
    subType: text("sub_type"),
    label: text("label"),
    parentCategory: text("parent_category").notNull().default("Retirement"),
    taxTreatment: text("tax_treatment").$type<TaxTreatment>().notNull(),
    // No contributionMethod/contributionValue here: the amount is always a Contribution
    // Profile's active-field entry (applyContribActiveFields), never an account-row fallback.
    employerMatchType: text("employer_match_type")
      .$type<EmployerMatchType>()
      .notNull(),
    employerMatchValue: decimalText("employer_match_value"),
    /** A percent match's rate as a fraction (0.5 = 50%): what is read;
     *  migration 0017 clears the whole-percent value where this is set. */
    employerMatchRate: decimalText("employer_match_rate"),
    employerMaxMatchPct: decimalText("employer_max_match_pct"),
    employerMatchTaxTreatment: text("employer_match_tax_treatment")
      .$type<MatchTaxTreatment>()
      .notNull()
      .default("pre_tax"),
    hsaCoverageType: text("hsa_coverage_type").$type<HsaCoverageType>(),
    autoMaximize: integer("auto_maximize", { mode: "boolean" })
      .notNull()
      .default(false),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ownership: text("ownership")
      .$type<AccountOwnership>()
      .notNull()
      .default("individual"),
    performanceAccountId: integer("performance_account_id").references(
      () => performanceAccounts.id,
      { onDelete: "set null" },
    ),
    targetAnnual: decimalText("target_annual"),
    allocationPriority: integer("allocation_priority").notNull().default(0),
    notes: text("notes"),
    isPayrollDeducted: integer("is_payroll_deducted", { mode: "boolean" }),
    priorYearContribAmount: decimalText("prior_year_contrib_amount")
      .notNull()
      .default("0"),
    priorYearContribYear: integer("prior_year_contrib_year"),
  },
  (table) => [
    index("contribution_accounts_job_id_idx").on(table.jobId),
    index("contribution_accounts_person_id_idx").on(table.personId),
    index("contribution_accounts_perf_acct_idx").on(table.performanceAccountId),
    index("contribution_accounts_acct_type_idx").on(table.accountType),
    index("contribution_accounts_parent_cat_idx").on(table.parentCategory),
    index("contribution_accounts_is_active_idx").on(table.isActive),
    // At most one active row per (job, accountType, parentCategory), or per person when jobless,
    // may carry employer match config: a group is matched on one row's terms
    // (computeGroupedEmployerMatch), so these indexes stop a second being written.
    uniqueIndex("contribution_accounts_job_match_unq")
      .on(table.jobId, table.accountType, table.parentCategory)
      .where(
        sql`${table.employerMatchType} <> 'none' AND ${table.jobId} IS NOT NULL AND ${table.isActive} = true`,
      ),
    uniqueIndex("contribution_accounts_person_match_unq")
      .on(table.personId, table.accountType, table.parentCategory)
      .where(
        sql`${table.employerMatchType} <> 'none' AND ${table.jobId} IS NULL AND ${table.isActive} = true`,
      ),
  ],
);

/**
 * Where a reference figure came from (tax-data file, carried forward, the
 * sync, or the household) — the reconcile updates shipped figures and never
 * the household's (lib/db/migrate/reference-reconcile-core.ts).
 */
export const referenceOriginColumns = {
  origin: text("origin").$type<TaxDataOrigin>().notNull().default("user"),
  /** The tax-data file's `dataVersion` a `seed`/`community` row came from. */
  sourceVersion: integer("source_version"),
  /** When the household last confirmed or changed this figure. */
  confirmedAt: integer("confirmed_at", { mode: "timestamp" }),
};

export const contributionLimits = sqliteTable(
  "contribution_limits",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    taxYear: integer("tax_year").notNull(),
    limitType: text("limit_type").notNull(),
    /** A dollar limit or a rate: eight integer digits hold a $1,000,000
     *  threshold, six places hold a rate. */
    value: decimalText("value").notNull(),
    notes: text("notes"),
    ...referenceOriginColumns,
  },
  (table) => [
    uniqueIndex("contribution_limits_year_type_idx").on(
      table.taxYear,
      table.limitType,
    ),
  ],
);

export const paycheckDeductions = sqliteTable(
  "paycheck_deductions",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    deductionName: text("deduction_name").notNull(),
    isPretax: integer("is_pretax", { mode: "boolean" }).notNull(),
    ficaExempt: integer("fica_exempt", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [index("paycheck_deductions_job_id_idx").on(table.jobId)],
);

/**
 * Pay on a job's checks besides salary and bonus, structural only (what it is, which taxes
 * apply); the per-check amount is the Salary Profile entry's `otherEarnings[id]`. `isCash`
 * false = imputed income (e.g. group-term life over $50k, IRC 79): taxed, not take-home.
 */
export const paycheckEarnings = sqliteTable(
  "paycheck_earnings",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    earningName: text("earning_name").notNull(),
    isCash: integer("is_cash", { mode: "boolean" }).notNull().default(true),
    federalTaxable: integer("federal_taxable", { mode: "boolean" })
      .notNull()
      .default(true),
    ficaTaxable: integer("fica_taxable", { mode: "boolean" })
      .notNull()
      .default(true),
  },
  (table) => [index("paycheck_earnings_job_id_idx").on(table.jobId)],
);
