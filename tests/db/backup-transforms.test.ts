import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  transformBackupToCurrentSchema,
  KNOWN_SCHEMA_VERSIONS,
  schemaEra,
  transformV07xToCurrent,
} from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";

const CURRENT_VERSION = "0000_v3_initial_schema"; // v0.4.0 squashed

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a minimal backup table set for testing. */
function makeBackup(overrides?: Record<string, unknown[]>) {
  return {
    annual_performance: [],
    account_performance: [],
    retirement_salary_overrides: [],
    retirement_budget_overrides: [],
    retirement_settings: [],
    contribution_accounts: [],
    savings_goals: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Current version — the ladder still runs
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — current version", () => {
  const head = pgJournal.entries.at(-1)!.tag;
  it.each([head, "unknown"])(
    "runs the ladder on a backup labelled %s at that version, leaving its input as it was",
    (label) => {
      const tables = makeBackup({ retirement_settings: [{ id: 1 }] });
      const result = transformBackupToCurrentSchema(tables, label, label);
      expect(result.transformed).toBe(false);
      expect(result.sourceVersion).toBe(label);
      expect(result.tables["retirement_settings"]).toEqual([
        expect.objectContaining({ id: 1, cp_ss_in_amount: true }),
      ]);
      expect(tables.retirement_settings).toEqual([{ id: 1 }]);
    },
  );
});

// ---------------------------------------------------------------------------
// Unknown version — rejected
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — unknown version", () => {
  it("throws for an unknown schema version", () => {
    expect(() =>
      transformBackupToCurrentSchema(
        makeBackup(),
        "9999_future_version",
        CURRENT_VERSION,
      ),
    ).toThrow(/Unknown schema version/);
  });

  it("error message includes the unknown version", () => {
    expect(() =>
      transformBackupToCurrentSchema(
        makeBackup(),
        "9999_future_version",
        CURRENT_VERSION,
      ),
    ).toThrow("9999_future_version");
  });
});

// ---------------------------------------------------------------------------
// v0.1.x → v0.2.0 transforms
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — v0.1.x to v0.2.0", () => {
  // ---- 0002: annual_performance category rename ----

  it("renames 'Retirement' to '401k/IRA' in annual_performance for pre-0002 backups", () => {
    const tables = makeBackup({
      annual_performance: [
        { id: 1, category: "Retirement" },
        { id: 2, category: "Brokerage" },
      ],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0001_drop_pg_enums",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
    expect(result.tables.annual_performance).toEqual([
      expect.objectContaining({ id: 1, category: "401k/IRA" }),
      expect.objectContaining({ id: 2, category: "Brokerage" }),
    ]);
  });

  it("does NOT rename category for post-0002 backups", () => {
    const tables = makeBackup({
      annual_performance: [{ id: 1, category: "Retirement" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0003_add_rollovers_column",
      CURRENT_VERSION,
    );
    // Should NOT be renamed because 0003 >= 0002
    expect(
      (result.tables.annual_performance![0] as Record<string, unknown>)
        .category,
    ).toBe("Retirement");
  });

  // ---- 0003: rollovers column ----

  it("adds rollovers column with default '0' for pre-0003 backups", () => {
    const tables = makeBackup({
      account_performance: [{ id: 1, contributions: "100" }],
      annual_performance: [{ id: 1, contributions: "200" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0002_rename_retirement_category",
      CURRENT_VERSION,
    );
    expect(
      (result.tables.account_performance![0] as Record<string, unknown>)
        .rollovers,
    ).toBe("0");
    expect(
      (result.tables.annual_performance![0] as Record<string, unknown>)
        .rollovers,
    ).toBe("0");
  });

  it("does not overwrite existing rollovers column", () => {
    const tables = makeBackup({
      account_performance: [{ id: 1, rollovers: "500" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0002_rename_retirement_category",
      CURRENT_VERSION,
    );
    expect(
      (result.tables.account_performance![0] as Record<string, unknown>)
        .rollovers,
    ).toBe("500");
  });

  // ---- 0005: contribution_profile_id ----

  it("adds contribution_profile_id null for pre-0005 backups", () => {
    const tables = makeBackup({
      retirement_salary_overrides: [{ id: 1, new_salary: "100000" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0004_ambiguous_wraith",
      CURRENT_VERSION,
    );
    expect(
      (result.tables.retirement_salary_overrides![0] as Record<string, unknown>)
        .contribution_profile_id,
    ).toBeNull();
  });

  // ---- 0006: audit columns ----

  it("adds created_by/updated_by null for pre-0006 backups", () => {
    const tables = makeBackup({
      retirement_budget_overrides: [{ id: 1, amount: "5000" }],
      retirement_salary_overrides: [{ id: 1, new_salary: "100000" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0005_cold_random",
      CURRENT_VERSION,
    );

    const budgetOverride = result.tables
      .retirement_budget_overrides![0] as Record<string, unknown>;
    expect(budgetOverride.created_by).toBeNull();
    expect(budgetOverride.updated_by).toBeNull();

    const salaryOverride = result.tables
      .retirement_salary_overrides![0] as Record<string, unknown>;
    expect(salaryOverride.created_by).toBeNull();
    expect(salaryOverride.updated_by).toBeNull();
  });

  // ---- 0007: filing_status ----

  it("adds filing_status null for pre-0007 backups", () => {
    const tables = makeBackup({
      retirement_settings: [{ id: 1, retirement_age: 65 }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0006_goofy_rawhide_kid",
      CURRENT_VERSION,
    );
    expect(
      (result.tables.retirement_settings![0] as Record<string, unknown>)
        .filing_status,
    ).toBeNull();
  });

  // ---- 0008: prior-year contribution columns ----

  it("adds prior_year_contrib columns for pre-0008 backups", () => {
    const tables = makeBackup({
      contribution_accounts: [{ id: 1, account_type: "ira" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0007_melted_swordsman",
      CURRENT_VERSION,
    );
    const account = result.tables.contribution_accounts![0] as Record<
      string,
      unknown
    >;
    expect(account.prior_year_contrib_amount).toBe("0");
    expect(account.prior_year_contrib_year).toBeNull();
  });

  // ---- v0.2.0: boolean column renames ----

  it("renames api_sync_enabled to is_api_sync_enabled in savings_goals", () => {
    const tables = makeBackup({
      savings_goals: [
        { id: 1, api_sync_enabled: true },
        { id: 2, api_sync_enabled: false },
      ],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0008_prior_year_contrib",
      CURRENT_VERSION,
    );
    const goals = result.tables.savings_goals! as Record<string, unknown>[];
    expect(goals[0]!.is_api_sync_enabled).toBe(true);
    expect(goals[0]!).not.toHaveProperty("api_sync_enabled");
    expect(goals[1]!.is_api_sync_enabled).toBe(false);
  });

  it("renames lt_brokerage_enabled to is_lt_brokerage_enabled in retirement_scenarios", () => {
    const tables = makeBackup({
      retirement_scenarios: [{ id: 1, lt_brokerage_enabled: true }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0008_prior_year_contrib",
      CURRENT_VERSION,
    );
    const scenario = result.tables.retirement_scenarios![0] as Record<
      string,
      unknown
    >;
    expect(scenario.is_lt_brokerage_enabled).toBe(true);
    expect(scenario).not.toHaveProperty("lt_brokerage_enabled");
  });
});

// ---------------------------------------------------------------------------
// Full cumulative transform from earliest version
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — full cumulative from 0000", () => {
  it("applies ALL transforms for a v0.1.0 initial backup", () => {
    const tables = makeBackup({
      annual_performance: [{ id: 1, category: "Retirement" }],
      account_performance: [{ id: 1, contributions: "100" }],
      retirement_salary_overrides: [{ id: 1, new_salary: "100000" }],
      retirement_budget_overrides: [{ id: 1, amount: "5000" }],
      retirement_settings: [{ id: 1, retirement_age: 65 }],
      retirement_scenarios: [{ id: 1, lt_brokerage_enabled: true }],
      contribution_accounts: [{ id: 1, account_type: "ira" }],
      savings_goals: [{ id: 1, api_sync_enabled: true }],
    });

    const result = transformBackupToCurrentSchema(
      tables,
      "0000_initial_schema",
      CURRENT_VERSION,
    );

    expect(result.transformed).toBe(true);

    // Category rename
    expect(
      (result.tables.annual_performance![0] as Record<string, unknown>)
        .category,
    ).toBe("401k/IRA");

    // Rollovers added
    expect(
      (result.tables.account_performance![0] as Record<string, unknown>)
        .rollovers,
    ).toBe("0");

    // Salary overrides: profile_id + audit cols
    const salaryOverride = result.tables
      .retirement_salary_overrides![0] as Record<string, unknown>;
    expect(salaryOverride.contribution_profile_id).toBeNull();
    expect(salaryOverride.created_by).toBeNull();
    expect(salaryOverride.updated_by).toBeNull();

    // Budget overrides: audit cols
    const budgetOverride = result.tables
      .retirement_budget_overrides![0] as Record<string, unknown>;
    expect(budgetOverride.created_by).toBeNull();
    expect(budgetOverride.updated_by).toBeNull();

    // Retirement settings: filing_status
    const settings = result.tables.retirement_settings![0] as Record<
      string,
      unknown
    >;
    expect(settings.filing_status).toBeNull();

    // Retirement scenarios: boolean rename
    const scenario = result.tables.retirement_scenarios![0] as Record<
      string,
      unknown
    >;
    expect(scenario.is_lt_brokerage_enabled).toBe(true);
    expect(scenario).not.toHaveProperty("lt_brokerage_enabled");

    // Contribution accounts: prior-year columns
    const account = result.tables.contribution_accounts![0] as Record<
      string,
      unknown
    >;
    expect(account.prior_year_contrib_amount).toBe("0");
    expect(account.prior_year_contrib_year).toBeNull();

    // Savings goals: boolean rename
    const goal = result.tables.savings_goals![0] as Record<string, unknown>;
    expect(goal.is_api_sync_enabled).toBe(true);
    expect(goal).not.toHaveProperty("api_sync_enabled");
  });
});

// ---------------------------------------------------------------------------
// Every known version is transformable
// ---------------------------------------------------------------------------

describe("KNOWN_SCHEMA_VERSIONS completeness", () => {
  it("every known version transforms without error", () => {
    for (const version of KNOWN_SCHEMA_VERSIONS) {
      const tables = makeBackup();
      // Should not throw
      const result = transformBackupToCurrentSchema(
        tables,
        version,
        CURRENT_VERSION,
      );
      expect(result.transformed).toBe(true);
      expect(result.sourceVersion).toBe(version);
    }
  });

  it("known versions list contains the expected tags", () => {
    // v0.1.x PG tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0000_initial_schema");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0008_prior_year_contrib");
    // v0.1.x SQLite tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0003_reflective_stardust");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0004_prior_year_contrib");
    // v0.2.x/v0.3.x tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0000_v2_initial_schema");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0006_light_lady_deathstrike");
    // Synthetic tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("v0.2_final");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("v0.3_final");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("v0.5_final");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("v0.6_final");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("v0.7_final");
    // v0.6.x tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0001_melodic_thaddeus_ross");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0002_blue_moon_knight");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0006_blue_gunslinger");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0002_nervous_major_mapleleaf");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0006_concerned_psylocke");
    // v0.7.x tags
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0000_v7_initial_schema");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0001_parched_karma");
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0001_fresh_masque");
    // v0.8.0 squash baseline
    expect(KNOWN_SCHEMA_VERSIONS).toContain("0000_v8_initial_schema");
    // Deliberately NOT a hardcoded length. That assertion had to be bumped
    // by hand on every migration, which is friction pushing in exactly the
    // wrong direction — the failure mode here is a tag being *missing*, and
    // a count that must be edited to go green encourages editing the count.
    // The journal-drift guard below checks real coverage instead; this only
    // asserts the list is internally sane.
    expect(new Set(KNOWN_SCHEMA_VERSIONS).size).toBe(
      KNOWN_SCHEMA_VERSIONS.length,
    );
  });

  it("SQLite tags transform correctly (same as PG equivalents)", () => {
    // 0003_reflective_stardust = PG 0004-0007 combined
    // Should NOT apply 0004-0007 changes (already included)
    const tables = makeBackup({
      retirement_settings: [{ id: 1 }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "0003_reflective_stardust",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
    // filing_status should NOT be added (0007 is included in reflective_stardust)
    const settings = result.tables.retirement_settings![0] as Record<
      string,
      unknown
    >;
    expect(settings).not.toHaveProperty("filing_status");
  });
});

// ---------------------------------------------------------------------------
// v0.5_final → v0.6.0 transform
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — v0.5_final to v0.6.0", () => {
  it("adds pending_rollovers as empty array when absent in v0.5 backup", () => {
    const tables = makeBackup({
      savings_goals: [{ id: 1, is_api_sync_enabled: true }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.5_final",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
    expect(result.tables["pending_rollovers"]).toEqual([]);
  });

  it("preserves existing pending_rollovers rows from v0.5 backup", () => {
    const tables = makeBackup({
      pending_rollovers: [{ id: 1, amount: "500" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.5_final",
      CURRENT_VERSION,
    );
    expect(result.tables["pending_rollovers"]).toEqual([
      { id: 1, amount: "500" },
    ]);
  });

  it("does not alter other tables during v0.5 transform", () => {
    const tables = makeBackup({
      savings_goals: [{ id: 1, is_api_sync_enabled: false }],
      annual_performance: [{ id: 1, category: "401k/IRA" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.5_final",
      CURRENT_VERSION,
    );
    expect(result.tables.savings_goals).toEqual([
      { id: 1, is_api_sync_enabled: false },
    ]);
    expect(result.tables.annual_performance).toEqual([
      { id: 1, category: "401k/IRA" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// v0.6_final → v0.7.0 transform
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — v0.6_final to v0.7.0", () => {
  it("adds utility_service and utility_reading as empty arrays when absent", () => {
    const tables = makeBackup({
      account_holdings: [{ id: 1 }],
      pending_rollovers: [{ id: 1 }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.6_final",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
    expect(result.tables["utility_service"]).toEqual([]);
    expect(result.tables["utility_reading"]).toEqual([]);
  });

  it("preserves existing utility_service/utility_reading rows", () => {
    const tables = makeBackup({
      utility_service: [{ id: 1, kind: "electric" }],
      utility_reading: [{ id: 1, service_id: 1, cost: "120.00" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.6_final",
      CURRENT_VERSION,
    );
    expect(result.tables["utility_service"]).toEqual([
      { id: 1, kind: "electric" },
    ]);
    expect(result.tables["utility_reading"]).toEqual([
      { id: 1, service_id: 1, cost: "120.00" },
    ]);
  });

  it("does not alter other tables during the v0.6_final transform", () => {
    const tables = makeBackup({
      savings_goals: [{ id: 1, is_api_sync_enabled: false }],
      annual_performance: [{ id: 1, category: "401k/IRA" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.6_final",
      CURRENT_VERSION,
    );
    expect(result.tables.savings_goals).toEqual([
      { id: 1, is_api_sync_enabled: false },
    ]);
    expect(result.tables.annual_performance).toEqual([
      { id: 1, category: "401k/IRA" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// v0.7.x — Retirement Profiles backfill (0032_curved_silhouette.sql mirror)
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — v0.7.x Retirement Profiles backfill", () => {
  // This transform used to stop at 0032's step A (empty retirement_profiles/
  // retirement_profile_people, null profile_id) — the INTERMEDIATE state
  // the real migration passes through before its own backfill runs, not
  // where a live upgrade actually lands. Restoring a genuinely old backup
  // (from before Retirement Profiles existed) left the Retirement Profile
  // Manager sidebar permanently empty with no in-app way to create a
  // profile (duplicate needs an existing profile to clone FROM).
  const PRE_0032_VERSION = "0000_v7_initial_schema";

  it("creates a 'Current Retirement' profile and points retirement_settings at it, when settings exist but no profile does", () => {
    const tables = makeBackup({
      people: [{ id: 1, name: "Alice", is_primary_user: true }],
      retirement_settings: [
        {
          id: 1,
          person_id: 1,
          retirement_age: 65,
          end_age: 95,
          social_security_monthly: "2500",
          ss_start_age: 67,
        },
      ],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      PRE_0032_VERSION,
      CURRENT_VERSION,
    );

    expect(result.tables["retirement_profiles"]).toHaveLength(1);
    const profile = result.tables["retirement_profiles"]![0] as Record<
      string,
      unknown
    >;
    expect(profile.name).toBe("Current Retirement");

    const settingsRow = result.tables["retirement_settings"]![0] as Record<
      string,
      unknown
    >;
    expect(settingsRow.profile_id).toBe(profile.id);
  });

  it("creates a retirement_profile_people row for every person (completeness invariant), even one with no settings row of their own", () => {
    const tables = makeBackup({
      people: [
        { id: 1, name: "Alice", is_primary_user: true },
        { id: 2, name: "Bob", is_primary_user: false },
      ],
      retirement_settings: [
        {
          id: 1,
          person_id: 1,
          retirement_age: 65,
          end_age: 95,
          social_security_monthly: "2500",
          ss_start_age: 67,
        },
      ],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      PRE_0032_VERSION,
      CURRENT_VERSION,
    );

    const people = result.tables["retirement_profile_people"] as Record<
      string,
      unknown
    >[];
    expect(people).toHaveLength(2);
    const bobRow = people.find((r) => r.person_id === 2)!;
    // Bob has no retirement_settings row of his own -- must fall back to
    // the primary person's (Alice's) values, not be skipped or zeroed.
    expect(bobRow.retirement_age).toBe(65);
    expect(bobRow.end_age).toBe(95);
    expect(bobRow.ss_start_age).toBe(67);
  });

  it("sets active_retirement_profile_id in app_settings so the Retirement page doesn't render blank", () => {
    const tables = makeBackup({
      people: [{ id: 1, name: "Alice", is_primary_user: true }],
      retirement_settings: [
        { id: 1, person_id: 1, retirement_age: 65, end_age: 95 },
      ],
      app_settings: [],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      PRE_0032_VERSION,
      CURRENT_VERSION,
    );

    const appSettings = result.tables["app_settings"] as Record<
      string,
      unknown
    >[];
    const activeRow = appSettings.find(
      (r) => r.key === "active_retirement_profile_id",
    );
    expect(activeRow).toBeDefined();
    const profile = result.tables["retirement_profiles"]![0] as Record<
      string,
      unknown
    >;
    expect(activeRow!.value).toBe(profile.id);
  });

  it("is a no-op when there is no retirement_settings data at all (fresh household, matches the migration's own WHERE EXISTS guard)", () => {
    const tables = makeBackup({ people: [], retirement_settings: [] });
    const result = transformBackupToCurrentSchema(
      tables,
      PRE_0032_VERSION,
      CURRENT_VERSION,
    );
    expect(result.tables["retirement_profiles"]).toEqual([]);
    expect(result.tables["retirement_profile_people"]).toEqual([]);
  });

  it("is idempotent — a backup that already has a real profile is left untouched", () => {
    const tables = makeBackup({
      people: [{ id: 1, name: "Alice", is_primary_user: true }],
      retirement_settings: [
        {
          id: 1,
          person_id: 1,
          profile_id: 42,
          retirement_age: 65,
          end_age: 95,
        },
      ],
      retirement_profiles: [{ id: 42, name: "My Real Plan" }],
      retirement_profile_people: [
        {
          id: 1,
          profile_id: 42,
          person_id: 1,
          retirement_age: 65,
          end_age: 95,
        },
      ],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      PRE_0032_VERSION,
      CURRENT_VERSION,
    );
    // 0038 adds the nullable retirement_profiles.tax_params_year
    // column to every restored row; the profile's identity is untouched.
    expect(result.tables["retirement_profiles"]).toEqual([
      { id: 42, name: "My Real Plan", tax_params_year: null },
    ]);
    const settingsRow = result.tables["retirement_settings"]![0] as Record<
      string,
      unknown
    >;
    expect(settingsRow.profile_id).toBe(42);
  });
});

// ---------------------------------------------------------------------------
// v0.7_final / v0.8.0 baseline — already current shape, transform is a no-op
// ---------------------------------------------------------------------------

describe("transformBackupToCurrentSchema — v0.7_final / v0.8.0 baseline", () => {
  // A fully-current v0.7.11 export: every v0.7-line table present, populated,
  // in final shape. The v0.8.0 squash changed no schema, so the transform
  // must return it byte-identical.
  const currentShapeBackup = () => ({
    ...makeBackup({
      retirement_profiles: [
        { id: 1, name: "Current Plan", tax_params_year: null },
      ],
      retirement_profile_people: [
        {
          id: 1,
          profile_id: 1,
          person_id: 1,
          retirement_age: 65,
          social_security_pia: null,
        },
      ],
      // Every column transformV07xToCurrent would otherwise backfill:
      retirement_settings: [
        {
          id: 1,
          person_id: 1,
          profile_id: 1,
          retirement_age: 65,
          distribution_tax_rate_traditional: null,
          distribution_tax_rate_roth: null,
          distribution_tax_rate_brokerage: null,
          distribution_tax_rate_hsa: null,
          cp_ss_in_amount: true,
          en_ss_in_amount: true,
          vd_ss_in_amount: true,
          rmd_ss_in_amount: true,
          // Tag 0022's switch: set, as every writer since sets it.
          roth_bracket_overlay: false,
        },
      ],
      scenarios: [{ id: 1, name: "Base", retirement_profile_id: null }],
      app_settings: [
        // JSON text, as a SQLite export holds it (the JSON-quote tag quotes bare text).
        { id: 1, key: "theme", value: '"dark"' },
        { id: 2, key: "active_retirement_profile_id", value: 1 },
      ],
      fpl_by_household: [{ id: 1, tax_year: 2026, amounts: {} }],
      tax_params: [{ id: 1, tax_year: 2026, version: 1 }],
      savings_planned_tx_settlements: [{ id: 1, planned_tx_id: 1 }],
      budget_item_category_links: [
        { id: 1, budget_item_id: 1, service: "ynab" },
      ],
      savings_goal_category_links: [
        { id: 1, savings_goal_id: 1, service: "ynab" },
      ],
      account_basis: [{ id: 1, performance_account_id: 1, owner_person_id: 1 }],
      salary_profiles: [{ id: 1, name: "Current", salaries: {} }],
      contribution_profiles: [{ id: 1, name: "Current" }],
    }),
  });

  for (const tag of ["v0.7_final", "0000_v8_initial_schema"]) {
    it(`round-trips a fully-current export unchanged (${tag})`, () => {
      const tables = currentShapeBackup();
      const before = JSON.stringify(tables);
      const result = transformBackupToCurrentSchema(
        tables,
        tag,
        CURRENT_VERSION,
      );
      // No table added or dropped, no row changed.
      expect(JSON.stringify(result.tables)).toBe(before);
    });

    it(`is importable (${tag})`, () => {
      expect(() =>
        transformBackupToCurrentSchema(makeBackup(), tag, CURRENT_VERSION),
      ).not.toThrow();
    });
  }

  // Regression: the cumulative era ladder runs transformV07xToCurrent for
  // every era, including v0.6/v0.5/older. That transform appends an
  // active-profile pointer row to app_settings — it must carry an `id` so
  // the row is column-compatible with the table's existing (id-bearing)
  // rows, or the restore INSERT NULL-fills the NOT NULL serial PK and aborts.
  it("appends the app_settings pointer with an id when backfilling a pre-0032 backup", () => {
    const tables = makeBackup({
      // v0.6_final shape: retirement_settings present, no retirement_profiles.
      retirement_settings: [{ id: 1, person_id: 1, retirement_age: 65 }],
      retirement_scenarios: [],
      app_settings: [{ id: 7, key: "theme", value: "dark" }],
    });
    const result = transformBackupToCurrentSchema(
      tables,
      "v0.6_final",
      CURRENT_VERSION,
    );
    const appSettings = result.tables["app_settings"] as Record<
      string,
      unknown
    >[];
    const pointer = appSettings.find(
      (r) => r["key"] === "active_retirement_profile_id",
    );
    expect(pointer).toBeDefined();
    expect(pointer!["id"]).toBe(8); // max(7) + 1
    // Every row now has the same key set — no NULL-filled NOT NULL column.
    const keySets = appSettings.map((r) => Object.keys(r).sort().join(","));
    expect(new Set(keySets).size).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Data isolation — transform doesn't mutate original
// ---------------------------------------------------------------------------

describe("transform immutability", () => {
  it("does not mutate the original tables object", () => {
    const original = {
      savings_goals: [{ id: 1, api_sync_enabled: true }],
    };
    const originalJson = JSON.stringify(original);

    transformBackupToCurrentSchema(
      original,
      "0008_prior_year_contrib",
      CURRENT_VERSION,
    );

    expect(JSON.stringify(original)).toBe(originalJson);
  });
});

// ---------------------------------------------------------------------------
// Empty/missing tables handled gracefully
// ---------------------------------------------------------------------------

describe("edge cases", () => {
  it("handles empty tables object", () => {
    const result = transformBackupToCurrentSchema(
      {},
      "0008_prior_year_contrib",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
    // v0.4 transform adds missing tables as empty arrays
    expect(result.tables["projection_overrides"]).toEqual([]);
    expect(result.tables["mc_user_presets"]).toEqual([]);
  });

  it("handles tables with empty arrays", () => {
    const tables = makeBackup(); // all arrays are empty
    const result = transformBackupToCurrentSchema(
      tables,
      "0000_initial_schema",
      CURRENT_VERSION,
    );
    expect(result.transformed).toBe(true);
  });

  it("handles tables not in VERSION_TABLE_NAMES gracefully", () => {
    const tables = {
      some_unknown_table: [{ foo: "bar" }],
      savings_goals: [{ id: 1, api_sync_enabled: false }],
    };
    const result = transformBackupToCurrentSchema(
      tables,
      "0008_prior_year_contrib",
      CURRENT_VERSION,
    );
    // Unknown table preserved as-is
    expect(result.tables.some_unknown_table).toEqual([{ foo: "bar" }]);
    // Known table transformed
    expect(
      (result.tables.savings_goals![0] as Record<string, unknown>)
        .is_api_sync_enabled,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Journal-drift guard
// ---------------------------------------------------------------------------

/**
 * Regression: KNOWN_SCHEMA_VERSIONS and schemaEra()'s v0.7 set were both
 * maintained by hand and both stopped at 0001. Tags 0002-0031 shipped without
 * being registered, so transformBackupToCurrentSchema threw "Unknown schema
 * version" for any backup taken between v0.7.0 and v0.7.10 — restore was
 * broken across nearly the whole v0.7 line, silently, until someone tried it.
 *
 * Post the v0.8.0 squash the journals hold a single tag each, so the
 * journal-vs-registry check below is thin. The historical v0.7 tag list
 * (V07_SCHEMA_TAGS, spread into KNOWN_SCHEMA_VERSIONS) is now frozen — no
 * journal validates it any more — so the count/endpoint assertions guard it
 * from being edited away.
 */
describe("schema-version registry tracks the drizzle journals", () => {
  const journalTags = (dir: string): string[] => {
    const journal = JSON.parse(
      readFileSync(path.join(process.cwd(), dir, "meta/_journal.json"), "utf8"),
    ) as { entries: { tag: string }[] };
    return journal.entries.map((e) => e.tag);
  };

  it.each([
    ["drizzle", "PostgreSQL"],
    ["drizzle-sqlite", "SQLite"],
  ])("every %s (%s) journal tag is importable", (dir) => {
    const known = KNOWN_SCHEMA_VERSIONS as readonly string[];
    const missing = journalTags(dir).filter((tag) => !known.includes(tag));
    expect(missing).toEqual([]);
  });

  // KNOWN_SCHEMA_VERSIONS and schemaEra() are separate hand-maintained
  // lists; a tag added to the first but forgotten in the second does NOT
  // throw — it silently runs the whole v0.1 → current rename ladder against
  // an already-current backup. Every real journal tag is post-v0.7, so none
  // may classify as "v0.1" (the fallthrough default).
  it.each([
    ["drizzle", "PostgreSQL"],
    ["drizzle-sqlite", "SQLite"],
  ])("no %s (%s) journal tag falls through schemaEra() to v0.1", (dir) => {
    const misclassified = journalTags(dir).filter(
      (tag) => schemaEra(tag) === "v0.1",
    );
    expect(misclassified).toEqual([]);
  });

  it("keeps the frozen historical v0.7 tag range registered", () => {
    const known = KNOWN_SCHEMA_VERSIONS as readonly string[];
    // Endpoints of the v0.7 line.
    expect(known).toContain("0000_v7_initial_schema");
    expect(known).toContain("0039_rich_prodigy"); // last v0.7.x PG migration
    expect(known).toContain("0038_broken_guardian"); // last v0.7.x SQLite migration
    // The v0.7 line ran 0000 + 0001-0039 (PG) / 0001-0038 (SQLite), with
    // several dialect-divergent names in 0001-0006 and 0025-0031. The
    // registry must still carry them all — a v0.7.x backup names one of
    // these and must not fall through to "Unknown schema version".
    const v07ish = known.filter((t) => /^00[0-3]\d_/.test(t));
    expect(v07ish.length).toBeGreaterThanOrEqual(50);
  });

  it("keeps the v0.8 line's tags registered after the v0.9.0 squash", () => {
    // They're gone from the journal, but backups taken on v0.8.x (and dev
    // backups on the pre-renumbering v0.9 tags) still name them.
    const known = KNOWN_SCHEMA_VERSIONS as readonly string[];
    for (const tag of [
      "0000_v8_initial_schema",
      "0004_v085_investments",
      "0009_v0810_profile_sets",
      "0012_v0814_perf_annotations",
      "0013_v090_tax_data_origin",
      "0016_v090_debts",
    ]) {
      expect(known).toContain(tag);
      expect(schemaEra(tag)).not.toBe("v0.1");
    }
  });

  it("routes the current baseline and the v0.7_final tag to the v0.7 transform, not a throw", () => {
    for (const tag of [
      "0000_v9_initial_schema",
      "0000_v8_initial_schema",
      "v0.7_final",
      "0000_v7_initial_schema",
      "0039_rich_prodigy",
    ]) {
      expect(() =>
        transformBackupToCurrentSchema(
          makeBackup(),
          tag,
          "0031_wide_winter_soldier",
        ),
      ).not.toThrow();
    }
  });
});

describe("transformBackupToCurrentSchema — 0006 Social Security switches", () => {
  it("a pre-0006 backup restores with the four existing switches on, VPW's absent", () => {
    const { tables } = transformBackupToCurrentSchema(
      { retirement_settings: [{ id: 1 }] },
      "0005_v092_filing_status_auto",
      "0006_v095_milestones",
    );
    const [row] = tables.retirement_settings as Record<string, unknown>[];
    expect(row).toMatchObject({
      cp_ss_in_amount: true,
      en_ss_in_amount: true,
      vd_ss_in_amount: true,
      rmd_ss_in_amount: true,
    });
    expect(row).not.toHaveProperty("vpw_ss_in_amount");
  });

  it("a backup that has the switches keeps its own values, null included", () => {
    const row = {
      id: 1,
      cp_ss_in_amount: null,
      en_ss_in_amount: false,
      vd_ss_in_amount: true,
      rmd_ss_in_amount: null,
      vpw_ss_in_amount: false,
    };
    const { tables } = transformBackupToCurrentSchema(
      { retirement_settings: [row] },
      "0005_v092_filing_status_auto",
      "0007_future",
    );
    expect(tables.retirement_settings).toEqual([expect.objectContaining(row)]);
  });
});

describe("transformBackupToCurrentSchema — 0032 selected scenario's tax rates", () => {
  it.each([
    ["a PostgreSQL backup's true", true],
    ["a SQLite backup's 1", 1],
  ])("%s moves the rates onto the settings row", (_, isSelected) => {
    const { tables } = transformBackupToCurrentSchema(
      {
        people: [{ id: 1, is_primary_user: isSelected }],
        retirement_settings: [
          { id: 1, person_id: 1, retirement_age: 65, end_age: 95 },
        ],
        retirement_scenarios: [
          {
            id: 1,
            is_selected: isSelected,
            distribution_tax_rate_traditional: "0.18",
            distribution_tax_rate_roth: "0",
            distribution_tax_rate_hsa: "0",
            distribution_tax_rate_brokerage: "0.12",
          },
        ],
      },
      "0031_mighty_energizer",
      CURRENT_VERSION,
    );
    expect(tables.retirement_settings).toEqual([
      expect.objectContaining({
        distribution_tax_rate_traditional: "0.18",
        distribution_tax_rate_brokerage: "0.12",
      }),
    ]);
  });
});

// The v0.7 step alone: the whole ladder then refuses these entries for
// lacking the later full entry shape (v0106-salary-entries.ts).
describe("transformV07xToCurrent — 0008 pinned salaries", () => {
  const restoredSalaries = (salaryOverrides: unknown) => {
    const tables = transformV07xToCurrent({
      people: [{ id: 1 }, { id: 2 }],
      salary_profiles: [
        { id: 1, name: "Invented", salary_overrides: salaryOverrides },
      ],
    });
    const [row] = tables.salary_profiles as Record<string, unknown>[];
    expect(row).not.toHaveProperty("salary_overrides");
    return row!["salaries"];
  };

  it.each([
    ["a PostgreSQL backup's object", { "1": 91000 }],
    ["a SQLite backup's JSON text", '{"1":91000}'],
  ])("%s keeps its pinned salary", (_, salaryOverrides) => {
    expect(restoredSalaries(salaryOverrides)).toEqual({
      "1": { mode: "fixed", salary: 91000 },
      "2": { mode: "job" },
    });
  });

  it.each([
    ["text that isn't JSON", "not json"],
    ["JSON that isn't an object", "[91000]"],
    ["null", null],
  ])("%s restores as every person following the job", (_, salaryOverrides) => {
    expect(restoredSalaries(salaryOverrides)).toEqual({
      "1": { mode: "job" },
      "2": { mode: "job" },
    });
  });
});
