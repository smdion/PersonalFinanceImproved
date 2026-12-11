/**
 * Portfolio server page. Its queries take client-resolved profile inputs, so it
 * prefetches nothing and the client fetches them.
 */

import { PortfolioContent } from "./portfolio-content";

export default function PortfolioPage() {
  return <PortfolioContent />;
}
