import type { ReactNode } from "react";
import { InlineEdit } from "@/components/ui/inline-edit";
import { formatPercent } from "@/lib/utils/format";
import {
  decimalToWhole,
  wholeToDecimal,
} from "@/components/retirement/sections/helpers";

/** One percent chip (inflation, withdrawal rate, raise). */
export function PercentChip({
  chipCls,
  labelCls,
  label,
  value,
  editable,
  onChange,
}: {
  chipCls: string;
  labelCls: string;
  label: ReactNode;
  /** Decimal fraction from settings (e.g. "0.035"), not a whole percent. */
  value: string;
  editable: boolean;
  /** Receives the new value as a decimal fraction, ready for buildSettingsPatch. */
  onChange: (decimalValue: string) => void;
}) {
  return (
    <span className={chipCls}>
      <span className={labelCls}>{label}</span>
      <InlineEdit
        value={decimalToWhole(value)}
        onSave={(v) => {
          const decimal = wholeToDecimal(v);
          if (decimal != null) onChange(decimal);
        }}
        formatDisplay={(v) => formatPercent(Number(v) / 100, 2)}
        parseInput={(v) => v.replace(/[^0-9.]/g, "")}
        type="number"
        className="text-caption"
        isEditable={editable}
      />
    </span>
  );
}
