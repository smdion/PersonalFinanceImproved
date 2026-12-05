import type { BasisEntry } from "@/lib/pure/accounts/basis-entry";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";
import { BelowZeroNote } from "@/components/performance/basis-below-zero";

export type BulkBasisGroupsProps = {
  groups: Map<number, BulkRow[]>;
  updateRow: (
    key: string,
    field: "contributionBasis" | "conversionBasis" | "latestConversionYear",
    value: string,
  ) => void;
};

/** The bulk form's accounts, grouped by owner, each with its basis fields. */
export function BulkBasisGroups({ groups, updateRow }: BulkBasisGroupsProps) {
  return (
    <>
      {Array.from(groups.entries()).map(([ownerPersonId, groupRows]) => (
        <div key={ownerPersonId}>
          <div className="border-strong text-primary mb-3 border-b-2 pb-1.5 text-sm font-semibold">
            {groupRows[0]!.ownerName}
          </div>
          <div className="space-y-3">
            {groupRows.map((row) => {
              const key = `${row.performanceAccountId}-${row.ownerPersonId}`;
              return (
                <div
                  key={key}
                  className="border-subtle border-b pb-3 last:border-0 last:pb-0"
                >
                  <div className="mb-1.5 text-sm font-medium">
                    {row.displayName}{" "}
                    <span className="text-caption text-faint">
                      {row.taxTypeLabel} · {row.year}
                    </span>
                  </div>
                  <BelowZeroNote below={row.belowZero} />
                  <div className="flex flex-wrap gap-3">
                    <label className="block w-40">
                      <span className="text-caption text-muted mb-0.5 block">
                        Basis (contributions)
                      </span>
                      <input
                        type="number"
                        className="border-default w-full rounded border px-1.5 py-1 text-sm"
                        value={row.contributionBasis}
                        onChange={(e) =>
                          updateRow(key, "contributionBasis", e.target.value)
                        }
                      />
                    </label>
                    <label className="block w-40">
                      <span className="text-caption text-muted mb-0.5 block">
                        Conversion basis
                      </span>
                      <input
                        type="number"
                        className="border-default w-full rounded border px-1.5 py-1 text-sm"
                        value={row.conversionBasis}
                        onChange={(e) =>
                          updateRow(key, "conversionBasis", e.target.value)
                        }
                      />
                    </label>
                    <label className="block w-32">
                      <span className="text-caption text-muted mb-0.5 block">
                        Latest conversion yr
                      </span>
                      <input
                        type="number"
                        className="border-default w-full rounded border px-1.5 py-1 text-sm"
                        value={row.latestConversionYear}
                        onChange={(e) =>
                          updateRow(key, "latestConversionYear", e.target.value)
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

export type BulkRow = {
  performanceAccountId: number;
  ownerPersonId: number;
  year: number;
  displayName: string;
  ownerName: string;
  taxTypeLabel: string;
  belowZero?: BasisBelowZero;
} & BasisEntry;
