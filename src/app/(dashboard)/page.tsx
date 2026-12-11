/**
 * Dashboard server page: prefetches the onboarding status (no input, so the key matches the
 * client's). The cards fetch on the client: their inputs come from client-resolved profiles.
 */

import { HydrationBoundary } from "@tanstack/react-query";
import { prefetchForPage } from "@/server/trpc-server";
import { DashboardContent } from "./dashboard-content";

export default async function DashboardPage() {
  const dehydratedState = await prefetchForPage(async (helpers) => {
    await helpers.settings.getOnboardingStatus
      .prefetch()
      .catch(() => undefined);
  });

  return (
    <HydrationBoundary state={dehydratedState}>
      <DashboardContent />
    </HydrationBoundary>
  );
}
