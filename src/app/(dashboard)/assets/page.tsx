/**
 * Assets server page. assets.computeSummary takes the client-resolved budget
 * profile, so it isn't prefetched: the client fetches it.
 */

import { AssetsContent } from "./assets-content";

export default function AssetsPage() {
  return <AssetsContent />;
}
