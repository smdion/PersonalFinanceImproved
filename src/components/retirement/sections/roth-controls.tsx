/** The Roth switches of the Taxes in Retirement panel's control grid: two cells, props in. */
import { RothConversionsControl } from "./roth-conversions-control";
import { RothOverlayToggle } from "./roth-overlay-toggle";
import type { Settings, UpsertSettingsMutation, IsEditable } from "./types";

type Props = {
  settings: Settings;
  upsertSettings: UpsertSettingsMutation;
  isEditable: IsEditable;
};

export function RothControls(props: Props) {
  return (
    <>
      <RothOverlayToggle {...props} />
      <RothConversionsControl {...props} />
    </>
  );
}
