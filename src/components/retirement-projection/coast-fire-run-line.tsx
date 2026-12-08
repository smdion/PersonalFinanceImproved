/** The Coast FIRE card's Simulated line before its run: not run yet, and the Run that starts
 *  the run the Coast FIRE scenarios share. */
import { COAST_FIRE_RUN_LABELS } from "@/lib/config/display-labels/coast-fire-run";
import { Button } from "@/components/ui/button";

export function CoastFireRunLine({ onRun }: { onRun: () => void }) {
  return (
    <div className="text-caption text-faint flex items-center gap-2 leading-tight">
      {COAST_FIRE_RUN_LABELS.notRun}
      <Button size="xs" variant="secondary" onClick={onRun}>
        {COAST_FIRE_RUN_LABELS.run}
      </Button>
    </div>
  );
}
