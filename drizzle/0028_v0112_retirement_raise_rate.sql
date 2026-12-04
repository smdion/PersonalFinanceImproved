-- v0.11.2 retirement raise rate (tag 0028). Before this SQL, the converter in
-- src/lib/db/migrate/v0112-retirement-raise-rate.ts gives each person in a
-- profile with a settings row a retirement_profile_people row, and gives each
-- such row the raise rate the engine read for that person; a row it adds takes
-- the household row's Rule of 55 setting. Then the settings table drops both
-- copies. Restore does the same to an older backup.
ALTER TABLE "retirement_settings" DROP COLUMN IF EXISTS "salary_annual_increase";--> statement-breakpoint
ALTER TABLE "retirement_settings" DROP COLUMN IF EXISTS "rule_of_55_override";
