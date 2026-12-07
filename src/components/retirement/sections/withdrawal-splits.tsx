/**
 * The saved Percentage-mode withdrawal splits of the Taxes in Retirement panel: a draft of the
 * split per account category, saved on "Save splits". Props in, one mutation out.
 */
"use client";

import { useState } from "react";
import { HelpTip } from "@/components/ui/help-tip";
import { formatPercent } from "@/lib/utils/format";
import { accountTextColor } from "@/lib/utils/colors";
import { rateNumberToStore } from "@/lib/utils/match-rate";
import {
  getAllCategories,
  getAccountTypeConfig,
  DEFAULT_WITHDRAWAL_SPLITS,
} from "@/lib/config/account-types";
import type { Settings, UpsertSettingsMutation, IsEditable } from "./types";
import { buildSettingsPatch } from "./settings-patch";

type Props = {
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  isEditable: IsEditable;
};

export function WithdrawalSplitsEditor({
  settings,
  upsertSettings,
  isEditable,
}: Props) {
  const persistedSplits =
    (settings.withdrawalSplits as Record<string, number> | null) ??
    DEFAULT_WITHDRAWAL_SPLITS;
  const [splitsDraft, setSplitsDraft] = useState<Record<string, number> | null>(
    null,
  );
  const effectiveSplits = splitsDraft ?? persistedSplits;
  const splitsTotal = getAllCategories().reduce(
    // A stored splits record can be partial (older versions saved one).
    (sum, c) => sum + (effectiveSplits[c] ?? 0),
    0,
  );

  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-muted text-xs font-medium tracking-wide uppercase">
          Withdrawal Splits
        </span>
        <HelpTip text="How a year's total withdrawal divides across accounts in Percentage mode. Values should sum to 100%. Only applies while Withdrawal Routing is set to Percentage." />
      </div>
      <div className="grid grid-cols-3 gap-3 md:grid-cols-5">
        {getAllCategories().map((cat) => (
          <label key={cat} className="block">
            <span className={`text-xs font-medium ${accountTextColor(cat)}`}>
              {getAccountTypeConfig(cat).displayLabel} %
            </span>
            <input
              type="number"
              min={0}
              max={100}
              disabled={!isEditable}
              // A stored splits record can be partial (older versions saved one).
              value={Math.round((effectiveSplits[cat] ?? 0) * 100)}
              onChange={(e) => {
                const v = rateNumberToStore(parseFloat(e.target.value));
                setSplitsDraft((prev) => ({
                  ...(prev ?? persistedSplits),
                  [cat]: isNaN(v) ? 0 : v,
                }));
              }}
              className="border-strong mt-1 block w-full rounded border px-2 py-1 text-right text-sm disabled:cursor-not-allowed disabled:opacity-50"
            />
          </label>
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        {Math.abs(splitsTotal - 1) > 0.001 && (
          <span className="text-caption text-amber-600">
            Splits total {formatPercent(splitsTotal)} — should be 100%.
          </span>
        )}
        {splitsDraft != null && isEditable && (
          <>
            <button
              type="button"
              onClick={() => {
                upsertSettings.mutate(
                  buildSettingsPatch(settings, {
                    withdrawalSplits: splitsDraft,
                  }),
                );
                setSplitsDraft(null);
              }}
              className="text-caption bg-accent/10 text-accent hover:bg-accent/20 rounded px-1.5 py-0.5"
            >
              Save splits
            </button>
            <button
              type="button"
              onClick={() => setSplitsDraft(null)}
              className="text-caption text-faint hover:text-secondary underline"
            >
              Cancel
            </button>
          </>
        )}
        {splitsDraft == null && settings.withdrawalSplits != null && (
          <button
            type="button"
            onClick={() =>
              upsertSettings.mutate(
                buildSettingsPatch(settings, { withdrawalSplits: null }),
              )
            }
            className="text-caption text-faint hover:text-secondary underline"
          >
            Reset to default splits
          </button>
        )}
      </div>
    </div>
  );
}
