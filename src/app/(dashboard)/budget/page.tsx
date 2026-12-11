/**
 * Budget server page. The profile list comes from the layout's shell
 * prefetch, and the active summary takes the client's column selection, so the
 * page prefetches nothing of its own.
 */

import { redirect } from "next/navigation";
import { BudgetContent } from "./budget-content";
import { PROFILE_TABS, profilesHref } from "@/lib/config/profile-tabs";

export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The profile tabs moved to /profiles — keep old links (?tab=whatif,
  // bookmarks) working.
  const { tab } = await searchParams;
  const profileTab = PROFILE_TABS.find((t) => t.key === tab);
  if (profileTab) redirect(profilesHref(profileTab.key));

  return <BudgetContent section="budget" />;
}
