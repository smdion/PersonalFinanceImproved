/**
 * Retirement server page. The projection's input comes from the client's
 * selections, so it isn't prefetched: the client fetches it.
 */

import { RetirementContent } from "./retirement-content";

export default function RetirementPage() {
  return <RetirementContent />;
}
