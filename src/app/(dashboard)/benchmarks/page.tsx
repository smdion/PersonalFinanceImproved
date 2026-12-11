/**
 * Benchmarks page: returns against the market, holdings, allocation, drift and
 * costs. No prefetch: a market-price fetch must not hold the page's HTML.
 */

import { BenchmarksContent } from "./benchmarks-content";

export default function BenchmarksPage() {
  return <BenchmarksContent />;
}
