-- v0.11.2 budget changes (tag 0031): the Retirement budget's changes by year live on each Retirement Profile.
-- After this SQL, the converter in src/lib/db/migrate/v0112-budget-changes.ts copies each year's
-- per-person row onto every profile, amounts unchanged. retirement_budget_overrides keeps its rows,
-- unread. It writes the app setting retirement_budget_changes_copied, so it copies once.
-- Restore does the same to an older backup.
CREATE TABLE `retirement_budget_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`profile_id` integer NOT NULL,
	`projection_year` integer NOT NULL,
	`override_monthly_budget` text NOT NULL,
	`notes` text,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`profile_id`) REFERENCES `retirement_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `retirement_budget_changes_profile_year_idx` ON `retirement_budget_changes` (`profile_id`,`projection_year`);--> statement-breakpoint
CREATE INDEX `retirement_budget_changes_profile_id_idx` ON `retirement_budget_changes` (`profile_id`);