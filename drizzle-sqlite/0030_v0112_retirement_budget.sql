-- v0.11.2 Retirement budget (tag 0030): the Retirement budget lives on each Retirement Profile.
-- After this SQL, the converter in src/lib/db/migrate/v0112-retirement-budget.ts copies the
-- three app settings the Retirement page sent as the Retirement budget onto every profile, read
-- as the page read them, and deletes the settings. Restore does the same to an older backup.
-- SET NULL (by hand: drizzle-kit drops it here): deleting a Budget Profile leaves the
-- Retirement budget on today's Budget.
ALTER TABLE `retirement_profiles` ADD `retirement_budget_profile_id` integer REFERENCES budget_profiles(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `retirement_profiles` ADD `retirement_budget_column` integer;--> statement-breakpoint
ALTER TABLE `retirement_profiles` ADD `retirement_budget_amount` text;--> statement-breakpoint
CREATE INDEX `retirement_profiles_retirement_budget_profile_id_idx` ON `retirement_profiles` (`retirement_budget_profile_id`);
