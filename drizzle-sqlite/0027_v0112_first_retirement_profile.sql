-- v0.11.2 first Retirement profile (tag 0027). An install with settings rows
-- but no Retirement profile gets "Current Retirement", active, as the restore
-- step gives a backup one (backup-transforms.ts). Each person's lowest-id
-- settings row joins it, so a second row can't break the unique key. Every
-- person gets a per-person row holding what the engine read: their own row's
-- values, else the household row's (the primary person's row, else the lowest
-- person id's). Its Rule of 55 setting is its own row's, else the household
-- row's, joined first. The settings row keeps its copy, which nothing reads.
-- The first statement marks the profile it makes with the tag as its
-- description; the others act only on the marked profile, and the last
-- clears the mark. So a profile the household made is never touched. The
-- active setting's JSON is the id's text.
INSERT INTO `retirement_profiles` (`name`, `description`)
SELECT 'Current Retirement', '0027_v0112_first_retirement_profile'
WHERE NOT EXISTS (SELECT 1 FROM `retirement_profiles`)
  AND EXISTS (SELECT 1 FROM `retirement_settings` WHERE `profile_id` IS NULL);--> statement-breakpoint
INSERT INTO `app_settings` (`key`, `value`)
SELECT 'active_retirement_profile_id', CAST(p.`id` AS TEXT)
FROM `retirement_profiles` p
WHERE p.`description` = '0027_v0112_first_retirement_profile'
ON CONFLICT (`key`) DO NOTHING;--> statement-breakpoint
INSERT INTO `retirement_profile_people` (`profile_id`, `person_id`, `retirement_age`, `end_age`, `social_security_monthly`, `ss_start_age`, `salary_annual_increase`)
SELECT p.`id`, s.`person_id`, s.`retirement_age`, s.`end_age`, s.`social_security_monthly`, s.`ss_start_age`, s.`salary_annual_increase`
FROM `retirement_settings` s CROSS JOIN `retirement_profiles` p
WHERE p.`description` = '0027_v0112_first_retirement_profile'
  AND s.`id` IN (SELECT min(`id`) FROM `retirement_settings` WHERE `profile_id` IS NULL GROUP BY `person_id`)
  AND NOT EXISTS (SELECT 1 FROM `retirement_profile_people` r WHERE r.`profile_id` = p.`id` AND r.`person_id` = s.`person_id`);--> statement-breakpoint
INSERT INTO `retirement_profile_people` (`profile_id`, `person_id`, `retirement_age`, `end_age`, `social_security_monthly`, `ss_start_age`, `salary_annual_increase`)
SELECT p.`id`, q.`id`, h.`retirement_age`, h.`end_age`, h.`social_security_monthly`, h.`ss_start_age`, h.`salary_annual_increase`
FROM `people` q CROSS JOIN `retirement_profiles` p CROSS JOIN (
  SELECT s.`retirement_age`, s.`end_age`, s.`social_security_monthly`, s.`ss_start_age`, s.`salary_annual_increase`
  FROM `retirement_settings` s
  WHERE s.`id` IN (SELECT min(`id`) FROM `retirement_settings` WHERE `profile_id` IS NULL GROUP BY `person_id`)
  ORDER BY s.`person_id` = (SELECT `id` FROM `people` ORDER BY `is_primary_user` DESC, `id` LIMIT 1) DESC, s.`person_id`
  LIMIT 1
) h
WHERE p.`description` = '0027_v0112_first_retirement_profile'
  AND NOT EXISTS (SELECT 1 FROM `retirement_profile_people` r WHERE r.`profile_id` = p.`id` AND r.`person_id` = q.`id`);--> statement-breakpoint
UPDATE `retirement_settings` SET `profile_id` = (SELECT `id` FROM `retirement_profiles` WHERE `description` = '0027_v0112_first_retirement_profile')
WHERE `id` IN (SELECT min(`id`) FROM `retirement_settings` WHERE `profile_id` IS NULL GROUP BY `person_id`)
  AND EXISTS (SELECT 1 FROM `retirement_profiles` WHERE `description` = '0027_v0112_first_retirement_profile');--> statement-breakpoint
UPDATE `retirement_profile_people` SET `rule_of_55_override` = COALESCE(
  (SELECT s.`rule_of_55_override` FROM `retirement_settings` s WHERE s.`profile_id` = `retirement_profile_people`.`profile_id` AND s.`person_id` = `retirement_profile_people`.`person_id`),
  (SELECT s.`rule_of_55_override` FROM `retirement_settings` s WHERE s.`profile_id` = `retirement_profile_people`.`profile_id`
   ORDER BY s.`person_id` = (SELECT `id` FROM `people` ORDER BY `is_primary_user` DESC, `id` LIMIT 1) DESC, s.`person_id`
   LIMIT 1))
WHERE `profile_id` IN (SELECT `id` FROM `retirement_profiles` WHERE `description` = '0027_v0112_first_retirement_profile');--> statement-breakpoint
UPDATE `retirement_profiles` SET `description` = NULL
WHERE `description` = '0027_v0112_first_retirement_profile';
