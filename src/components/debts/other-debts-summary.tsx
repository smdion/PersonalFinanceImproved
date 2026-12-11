import { formatCurrency } from "@/lib/utils/format";
import { MissingMappedNote } from "@/components/ui/missing-mapped-note";

/** The other-debts figures outside the itemized list: the typed figure and mapped cards. */
export function OtherDebtsSummary({
  summary,
}: {
  summary: {
    manual: number;
    creditCardMapped: number;
    /** Mapped cards the budget app doesn't list, left out of `creditCardMapped`. */
    creditCardMissing: number;
  };
}) {
  const { manual, creditCardMapped, creditCardMissing } = summary;
  if (manual <= 0 && creditCardMapped <= 0 && creditCardMissing === 0)
    return null;
  return (
    <div className="text-muted mt-3 space-y-1 border-t pt-2 text-xs">
      {manual > 0 && (
        <div className="flex justify-between">
          <span>Other debts, not itemized (set on Net Worth)</span>
          <span className="tabular-nums">{formatCurrency(manual)}</span>
        </div>
      )}
      {(creditCardMapped > 0 || creditCardMissing > 0) && (
        <div className="flex justify-between">
          <span>
            Credit cards (from your budget)
            <MissingMappedNote count={creditCardMissing} noun="card" />
          </span>
          <span className="tabular-nums">
            {formatCurrency(creditCardMapped)}
          </span>
        </div>
      )}
    </div>
  );
}
