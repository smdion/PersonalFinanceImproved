-- v0.11.2 retirement one source (tag 0026). Before this SQL, the converter in
-- src/lib/db/migrate/v0112-retirement-one-source.ts gives each empty
-- retirement_profile_people.rule_of_55_override the value the engine read for
-- it, from the profile's household settings row. Then the settings table drops
-- the copy and raises_during_retirement, which nothing reads. Restore does the
-- same to an older backup. people.spouse_person_id gets its foreign-key index.
CREATE INDEX "people_spouse_person_id_idx" ON "people" USING btree ("spouse_person_id");--> statement-breakpoint
ALTER TABLE "retirement_settings" DROP COLUMN IF EXISTS "raises_during_retirement";--> statement-breakpoint
ALTER TABLE "retirement_settings" DROP COLUMN IF EXISTS "rule_of_55_override";
