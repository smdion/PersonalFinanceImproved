/** The Dollars toggle and help, in the toolbar and the Strategy Comparison. */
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
          learnMoreHref="/retirement/methodology"
          lines={[
            "Today's $: what it buys now (prices divided out at your Inflation rate; each Simulation trial at its own).",
            "Future $: what the statement will say.",
            "Spending that grows slower than inflation shows as falling in Today's $.",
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
