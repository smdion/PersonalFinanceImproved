/**
 * The plan's raise as a label: one rate, or each person's when they differ
 * (salaries grow at each person's own rate). None stored reads "Not set".
 */
import { RAISE_RATE_NOT_SET } from "@/lib/config/display-labels";
import { formatPercent } from "@/lib/utils/format";

const rateLabel = (rate: number | null) =>
  rate == null ? RAISE_RATE_NOT_SET : formatPercent(rate, 1);

export function annualRaiseLabel(
  householdRate: number | null,
  people?: ReadonlyArray<{
    name?: string | null;
    salaryAnnualIncrease?: number | string | null;
  }>,
): string {
  const rates = (people ?? []).map((p) => ({
    name: p.name,
    rate:
      p.salaryAnnualIncrease == null ? null : Number(p.salaryAnnualIncrease),
  }));
  if (rates.length < 2 || new Set(rates.map((r) => r.rate)).size < 2)
    return rateLabel(householdRate);
  return rates
    .map((r) => `${r.name ?? "Person"} ${rateLabel(r.rate)}`)
    .join(", ");
}
