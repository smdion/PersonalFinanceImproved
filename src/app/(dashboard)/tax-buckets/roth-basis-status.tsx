import type { RothBasisMeta } from "@/lib/pure/accounts/account-balances.types";
import { belowZeroNote } from "@/components/performance/basis-below-zero";

export function isoDateOnly(d: string | Date | null): string {
  if (!d) return "";
  const s = typeof d === "string" ? d : d.toISOString();
  return s.slice(0, 10);
}

/** A stored Roth basis row's status under its form: reviewed or carried
 *  forward, and any saved figure below zero, which counts as $0. */
export function RothBasisStatus({ meta }: { meta: RothBasisMeta }) {
  return (
    <>
      <span className="text-faint">
        {meta.isSeeded
          ? `carried forward from ${meta.year - 1}, not yet reviewed for ${meta.year}`
          : `updated ${isoDateOnly(meta.updatedAt)} for ${meta.year}`}
      </span>
      {meta.belowZero && (
        <span role="note" className="text-amber-600">
          {belowZeroNote(meta.belowZero)}
        </span>
      )}
    </>
  );
}
