/**
 * Invented Salary Profiles for the bonus-year tag's migrator tests: each profile's entries
 * before the tag, and after it for a given upgrade year. Amounts are invented.
 */
import { complete } from "./salary-entries-cases";

export { BONUS_YEAR_TAG as TAG } from "@/lib/db/migrate/v0112-bonus-year";

/** The household zone the installs hold: UTC, so the year is the UTC year. */
export const ZONE_SETTING = { key: "household_timezone", value: "Etc/UTC" };

/** The jobs the entries are keyed by (the job-entries tag keeps only these on a replay). */
export const JOB_IDS = [1, 2, 3];

export const PROFILES = [
  {
    id: 101,
    name: "Invented bare",
    before: {
      "1": complete({ bonusOverride: 6_000 }),
      "2": complete({ bonusOverride: null }),
    },
    after: (year: number) => ({
      "1": complete({ bonusOverride: { amount: 6_000, year } }),
      "2": complete({ bonusOverride: null }),
    }),
  },
  {
    id: 102,
    name: "Invented grouped",
    before: { "3": complete({ bonusOverride: { amount: 2_500, year: 2024 } }) },
    after: () => ({
      "3": complete({ bonusOverride: { amount: 2_500, year: 2024 } }),
    }),
  },
];
