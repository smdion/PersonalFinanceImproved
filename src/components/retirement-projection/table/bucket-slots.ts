/** Tax bucket mapping for the projection table: which account types and specs belong to a bucket. */
import {
  getAllCategories,
  ACCOUNT_TYPE_CONFIG,
  isTaxFreeBucket,
  isPreTaxType,
} from "@/lib/config/account-types";
import { TAX_TREATMENT_TO_TAX_TYPE } from "@/lib/config/tax-treatment-buckets";

/** Tax bucket mapping. Data-driven: add a bucket here, everything else follows. */
export const bucketSlotMap: Record<
  string,
  {
    /** Only match slots whose category is this value (null = all categories). */
    categoryFilter: string | null;
    /** DB tax treatment values that belong to this bucket (null = all). Derived from TAX_TREATMENT_TO_TAX_TYPE. */
    specTreatments: Set<string> | null;
    /** Tax field string for itemTaxType(). */
    taxField: string | undefined;
  }
> = {
  preTax: {
    categoryFilter: null,
    specTreatments: new Set(
      Object.entries(TAX_TREATMENT_TO_TAX_TYPE)
        .filter(([, v]) => isPreTaxType(v))
        .map(([k]) => k),
    ),
    taxField: "traditional",
  },
  taxFree: {
    categoryFilter: null,
    specTreatments: new Set(
      Object.entries(TAX_TREATMENT_TO_TAX_TYPE)
        .filter(([, v]) => isTaxFreeBucket(v))
        .map(([k]) => k),
    ),
    taxField: "roth",
  },
  ...Object.fromEntries(
    getAllCategories()
      .filter((cat) => !ACCOUNT_TYPE_CONFIG[cat].supportsRothSplit)
      .map((cat) => [
        ACCOUNT_TYPE_CONFIG[cat].taxBucketKey,
        {
          categoryFilter: cat,
          specTreatments: null,
          taxField: undefined,
        },
      ]),
  ),
};

/** Set of categories that have their own tax buckets (not roth_traditional). */
export const _singleBucketCategories = new Set<string>(
  getAllCategories().filter(
    (cat) => !ACCOUNT_TYPE_CONFIG[cat].supportsRothSplit,
  ),
);

/** Filter specs for a tax bucket — data-driven via bucketSlotMap + TAX_TREATMENT_TO_TAX_TYPE. */
export function filterSpecsForBucket<
  T extends { taxTreatment?: string; category?: string },
>(specs: T[], bucket: string): T[] {
  const map = bucketSlotMap[bucket];
  if (!map) return specs;
  // For buckets with a category filter (hsa, afterTax), only include matching specs
  if (map.categoryFilter)
    return specs.filter((s) => s.category === map.categoryFilter);
  // For preTax/taxFree (no category filter), exclude single-bucket categories
  // that have their own dedicated tax bucket (hsa, brokerage)
  const filtered = specs.filter(
    (s) => !s.category || !_singleBucketCategories.has(s.category),
  );
  if (!map.specTreatments) return filtered;
  return filtered.filter(
    (s) => s.taxTreatment != null && map.specTreatments!.has(s.taxTreatment),
  );
}
