import type { ReactNode } from "react";
import { InlineEdit } from "@/components/ui/inline-edit";
import { formatPercent } from "@/lib/utils/format";
import {
  buildPercentPatch,
  decimalToWhole,
} from "@/components/retirement/sections/helpers";
import type {
  Settings,
  UpsertSettingsMutation,
} from "@/components/retirement/sections/types";

/** One percent chip (inflation, withdrawal rate): shows the setting and saves an edit. */
export function PercentChip({
  chipCls,
  labelCls,
  label,
  field,
  settings,
  upsertSettings,
  editable,
}: {
  chipCls: string;
  labelCls: string;
  label: ReactNode;
  /** A percent setting stored as a decimal fraction (e.g. "0.035"). */
  field: "annualInflation" | "withdrawalRate";
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  editable: boolean;
}) {
  return (
    <span className={chipCls}>
      <span className={labelCls}>{label}</span>
      <InlineEdit
        value={decimalToWhole(settings[field])}
        onSave={(v) => {
          const patch = buildPercentPatch(settings, field, v);
          if (patch) upsertSettings.mutate(patch);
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
