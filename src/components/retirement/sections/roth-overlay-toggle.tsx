/**
 * The Roth bracket overlay switch of the Taxes in Retirement panel: whether Waterfall caps
 * Traditional draws at the Bracket Ceiling. Props in, one mutation out.
 */
"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { Toggle } from "@/components/ui/toggle";
import {
  ROTH_BRACKET_OVERLAY_HELP,
  ROTH_BRACKET_OVERLAY_LABEL,
} from "@/lib/config/display-labels";
import type { Settings, UpsertSettingsMutation, IsEditable } from "./types";
import { buildSettingsPatch } from "./settings-patch";

type Props = {
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  isEditable: IsEditable;
};

export function RothOverlayToggle({
  settings,
  upsertSettings,
  isEditable,
}: Props) {
  return (
    <div>
      <span className="text-muted">
        {ROTH_BRACKET_OVERLAY_LABEL}
        <HelpTip text={ROTH_BRACKET_OVERLAY_HELP} />
      </span>
      <div>
        <Toggle
          isChecked={settings.rothBracketOverlay}
          onChange={(checked) =>
            upsertSettings.mutate(
              buildSettingsPatch(settings, { rothBracketOverlay: checked }),
            )
          }
          ariaLabel={ROTH_BRACKET_OVERLAY_LABEL}
          disabled={!isEditable}
        />
      </div>
    </div>
  );
}
