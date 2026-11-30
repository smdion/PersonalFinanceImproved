"use client";

import { PLAN_PROFILE_KIND_TITLES } from "@/lib/config/plans";
import { useActiveContributionProfile } from "@/lib/hooks/use-active-contrib-profile";
import { useActiveSalaryProfile } from "@/lib/hooks/use-active-salary-profile";
import { useActiveRetirementProfile } from "@/lib/hooks/use-active-retirement-profile";

/** One line per kind whose saved active profile is gone or can't be read: none is active
 *  until one is picked below (nothing picks one on its own); Retirement falls back to its
 *  first profile, as the Projection does. */
export function MissingActiveProfileNote() {
  const [, , salary] = useActiveSalaryProfile();
  const [, , contribution] = useActiveContributionProfile();
  const [, , retirementFallback] = useActiveRetirementProfile();
  const none = "none is active";
  const lines = [
    salary && [PLAN_PROFILE_KIND_TITLES.salary, none],
    contribution && [PLAN_PROFILE_KIND_TITLES.contribution, none],
    retirementFallback && [
      PLAN_PROFILE_KIND_TITLES.retirement,
      "the first one is used",
    ],
  ].filter((line) => line !== false);
  return lines.map(([title, why]) => (
    <p key={title} className="text-caption text-amber-700 dark:text-amber-400">
      The saved active {title} profile is gone, so {why}.
    </p>
  ));
}
