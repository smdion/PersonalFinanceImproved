-- v0.11.2 budget changes (tag 0031): the Retirement budget's changes by year live on each Retirement Profile.
-- After this SQL, the converter in src/lib/db/migrate/v0112-budget-changes.ts copies each year's
-- per-person row onto every profile, amounts unchanged. retirement_budget_overrides keeps its rows,
-- unread. It writes the app setting retirement_budget_changes_copied, so it copies once.
-- Restore does the same to an older backup.
CREATE TABLE "retirement_budget_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"projection_year" integer NOT NULL,
	"override_monthly_budget" numeric(14, 2) NOT NULL,
	"notes" text,
	"created_by" text,
	"updated_by" text
);
--> statement-breakpoint
ALTER TABLE "retirement_budget_changes" ADD CONSTRAINT "retirement_budget_changes_profile_id_retirement_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."retirement_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "retirement_budget_changes_profile_year_idx" ON "retirement_budget_changes" USING btree ("profile_id","projection_year");--> statement-breakpoint
CREATE INDEX "retirement_budget_changes_profile_id_idx" ON "retirement_budget_changes" USING btree ("profile_id");