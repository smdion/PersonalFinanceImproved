/** A year's reinvested-money lines (`reinvestedItems`), as every projection tooltip shows them. */
import { formatCurrency } from "@/lib/utils/format";
import type { TooltipLineItem } from "./types";
import { tipColorClass } from "./projection-display";

export function ReinvestedLines({ items }: { items: TooltipLineItem[] }) {
  return items.map((item) => (
    <div
      key={item.label}
      className={`flex justify-between gap-4 ${tipColorClass[item.color ?? "amber"]}/70 text-caption`}
    >
      <span>{item.label}</span>
      <span className="tabular-nums">
        {item.prefix}
        {formatCurrency(item.amount)}
      </span>
    </div>
  ));
}
