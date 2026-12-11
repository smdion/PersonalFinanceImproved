/**
 * Tax Optimization server page. Its queries take the client's profile
 * selection, so it prefetches nothing and the client fetches them.
 */

import { TaxOptimizationContent } from "./tax-optimization-content";

export default function TaxOptimizationPage() {
  return <TaxOptimizationContent />;
}
