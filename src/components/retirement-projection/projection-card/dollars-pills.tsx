/** The Dollars toggle and its help, on every page with a Today's $ view. */
import { HelpTip } from "@/components/ui/help-tip";
import type { DollarBasis } from "@/lib/config/enum-values";
import { PillBtn, LabeledPillGroup } from "../pill-btn";

export function DollarsPills({
  dollarMode,
  setDollarMode,
}: {
  dollarMode: DollarBasis;
  setDollarMode: (mode: DollarBasis) => void;
}) {
  return (
    <LabeledPillGroup
      label="Dollars"
      helpTip={
        <HelpTip
          lines={[
            "Today's $: what it buys now, with inflation divided out.",
            "Future $: what the statement will say.",
            "A figure that grows slower than inflation shows as falling in Today's $.",
          ]}
        />
      }
    >
      <PillBtn
        active={dollarMode === "real"}
        onClick={() => setDollarMode("real")}
        label="Today's $"
      />
      <PillBtn
        active={dollarMode === "nominal"}
        onClick={() => setDollarMode("nominal")}
        label="Future $"
      />
    </LabeledPillGroup>
  );
}
