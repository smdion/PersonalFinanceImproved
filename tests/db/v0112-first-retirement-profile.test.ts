/**
 * The first-retirement-profile tag on restore: a backup from before it,
 * with settings rows and no Retirement profile, restores with "Current
 * Retirement", active, as the tag's SQL makes it live (the restore's
 * Retirement Profiles step, backup-transforms.ts). Each person's
 * lowest-id settings row joins the profile, so a second one can't break
 * its unique key; a restore run again writes nothing more, and a backup
 * that has a profile restores as it is.
 */
import { describe, it, expect } from "vitest";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import {
  ADOPTION,
  HELD_PROFILE,
  PEOPLE,
  SETTINGS,
  TAG,
  type Adoption,
} from "./first-retirement-profile-cases";

type Tables = Record<string, Record<string, unknown>[]>;
const TAGS = pgJournal.entries.map((e) => e.tag);

/** A backup's rows as stored before the tag (and `profile`, when given). */
const backup = (profile?: { id: number; name: string }): Tables => ({
  people: PEOPLE.map((p) => ({
    id: p.id,
    name: p.name,
    date_of_birth: "1980-01-01",
    is_primary_user: p.primary,
  })),
  app_settings: [{ id: 1, key: "budget_active_column", value: 0 }],
  retirement_profiles: profile
    ? [{ id: profile.id, name: profile.name, created_at: "2026-01-01" }]
    : [],
  retirement_settings: SETTINGS.map((s) => ({
    id: s.id,
    profile_id: null,
    person_id: s.personId,
    retirement_age: s.retirementAge,
    end_age: s.endAge,
    social_security_monthly: s.socialSecurityMonthly,
    ss_start_age: s.ssStartAge,
    salary_annual_increase: s.raiseRate,
    rule_of_55_override: s.ruleOf55,
  })),
  retirement_profile_people: [],
});

/** The profiles, the active setting, the settings rows' profile and the
 *  first profile's per-person rows, from a backup's rows. */
function adoption(t: Record<string, unknown[]>): Adoption {
  const rows = (table: string) => (t[table] ?? []) as Record<string, unknown>[];
  const profiles = rows("retirement_profiles");
  const first = profiles[0]?.["id"];
  const active = rows("app_settings").find(
    (r) => r["key"] === "active_retirement_profile_id",
  );
  return {
    profiles: profiles.map((p) => String(p["name"])),
    activeIsFirst: active !== undefined && active["value"] === first,
    settings: rows("retirement_settings").map((s) => ({
      id: Number(s["id"]),
      inProfile: s["profile_id"] != null && s["profile_id"] === first,
    })),
    personRows: rows("retirement_profile_people")
      .filter((r) => r["profile_id"] === first)
      .map((r) => ({
        personId: Number(r["person_id"]),
        retirementAge: Number(r["retirement_age"]),
        endAge: Number(r["end_age"]),
        socialSecurityMonthly: Number(r["social_security_monthly"]),
        ssStartAge: Number(r["ss_start_age"]),
        raiseRate: Number(r["salary_annual_increase"]),
        ruleOf55:
          r["rule_of_55_override"] == null
            ? null
            : r["rule_of_55_override"] === true,
      }))
      .sort((a, b) => a.personId - b.personId),
  };
}

/** A backup from the tag before this one, restored to the current schema. */
const restored = (tables: Tables) =>
  transformBackupToCurrentSchema(
    tables,
    TAGS[TAGS.indexOf(TAG) - 1]!,
    TAGS.at(-1)!,
  ).tables;

describe("the first-retirement-profile tag", () => {
  it("is the journal's tag after the retirement one-source tag in both dialects", () => {
    expect(TAGS.indexOf(TAG)).toBe(
      TAGS.indexOf("0026_v0112_retirement_one_source") + 1,
    );
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
  });

  it("a backup from before the tag restores with its first profile, active", () => {
    expect(adoption(restored(backup()))).toEqual(ADOPTION);
  });

  it("a restored backup restored again is unchanged", () => {
    const once = restored(backup());
    const twice = restored(structuredClone(once) as Tables);
    expect(adoption(twice)).toEqual(adoption(once));
    expect(twice["retirement_profile_people"]).toEqual(
      once["retirement_profile_people"],
    );
  });

  it("a backup that has a profile restores as it is", () => {
    expect(adoption(restored(backup(HELD_PROFILE)))).toEqual({
      profiles: [HELD_PROFILE.name],
      activeIsFirst: false,
      settings: SETTINGS.map((s) => ({ id: s.id, inProfile: false })),
      personRows: [],
    });
  });

  it("a backup with no settings rows restores with no profile", () => {
    const tables = restored({ ...backup(), retirement_settings: [] });
    expect(tables["retirement_profiles"]).toEqual([]);
  });
});
