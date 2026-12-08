import { InlineEdit } from "@/components/ui/inline-edit";
import { Button } from "@/components/ui/button";
import { raiseSettingText, RAISE_WORDS } from "@/lib/config/display-labels";
import { buildSettingsPatch } from "./settings-patch";
import { buildPercentPatch, raiseRateField } from "./helpers";
import type { Settings, UpsertSettingsMutation } from "./types";

/** The post-retirement raise's control: "Follow inflation" (no raise set) or a raise a year in
 *  dollars. Typing a rate sets it; the Follow inflation button clears it. */
export function RaiseControl({
  settings,
  upsertSettings,
  editable,
  className,
}: {
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  editable: boolean;
  className: string;
}) {
  const followInflation = () =>
    upsertSettings.mutate(
      buildSettingsPatch(settings, { postRetirementInflation: null }),
    );
  return (
    <>
      <InlineEdit
        value={raiseRateField(settings.postRetirementInflation)}
        onSave={(v) => {
          const patch = buildPercentPatch(
            settings,
            "postRetirementInflation",
            v,
          );
          if (patch) upsertSettings.mutate(patch);
        }}
        formatDisplay={(v) =>
          raiseSettingText(v === "" ? null : Number(v) / 100)
        }
        parseInput={(v) => v.replace(/[^0-9.]/g, "")}
        type="number"
        className={className}
        isEditable={editable}
      />
      {editable && settings.postRetirementInflation != null && (
        <Button
          variant="ghost"
          size="xs"
          className="ml-1"
          onClick={followInflation}
        >
          {RAISE_WORDS.followInflation}
        </Button>
      )}
    </>
  );
}
