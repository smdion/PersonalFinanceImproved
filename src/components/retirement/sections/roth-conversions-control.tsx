/**
 * The Roth Conversions switch of the Taxes in Retirement panel, and its target bracket while on.
 * Props in, one mutation out.
 */
"use client";

import { HelpTip } from "@/components/ui/help-tip";
import type { Settings, UpsertSettingsMutation, IsEditable } from "./types";
import { buildSettingsPatch } from "./settings-patch";
import { rothTargetOf } from "./helpers";
import { ConversionRateOptions, conversionRateValue } from "./rate-options";

type Props = {
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  isEditable: IsEditable;
};

export function RothConversionsControl({
  settings,
  upsertSettings,
  isEditable,
}: Props) {
  return (
    <div>
      <span className="text-muted">
        Roth Conversions
        <HelpTip text="Automatically convert Traditional balances to Roth each year to fill the target bracket. Most valuable during the 'golden window' between retirement and RMD age. Tax on conversions is paid from brokerage." />
      </span>
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            upsertSettings.mutate(
              buildSettingsPatch(settings, {
                enableRothConversions: !settings.enableRothConversions,
              }),
            );
          }}
          disabled={!isEditable}
          className={`rounded px-2 py-0.5 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
            settings.enableRothConversions
              ? "bg-green-100 text-green-700"
              : "bg-surface-elevated text-muted"
          }`}
        >
          {settings.enableRothConversions ? "On" : "Off"}
        </button>
        {settings.enableRothConversions && (
          <select
            aria-label="Roth conversion target bracket"
            value={conversionRateValue(settings.rothConversionTarget)}
            onChange={(e) => {
              upsertSettings.mutate(
                buildSettingsPatch(settings, {
                  rothConversionTarget: e.target.value,
                }),
              );
            }}
            disabled={!isEditable}
            className="rounded border px-1.5 py-0.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ConversionRateOptions
              saved={settings.rothConversionTarget}
              ceiling={rothTargetOf(settings.rothBracketTarget)}
            />
          </select>
        )}
      </div>
    </div>
  );
}
