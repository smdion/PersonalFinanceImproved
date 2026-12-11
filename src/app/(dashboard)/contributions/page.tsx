/**
 * Contributions server page. contributionProfile.list comes from the layout's
 * shell prefetch, and computeSummary needs client-resolved profile ids, so the
 * page prefetches nothing of its own.
 */

import { ContributionsContent } from "./contributions-content";

export default function ContributionsPage() {
  return <ContributionsContent />;
}
