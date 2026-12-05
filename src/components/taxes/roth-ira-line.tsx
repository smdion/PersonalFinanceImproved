/** The Household Income card's Roth IRA line: MAGI and the advice in a few words (useRothIra). */
import { FocusLink } from "@/components/ui/focus-link";
import { formatCurrency } from "@/lib/utils/format";
import { useRothIra } from "@/lib/hooks/use-roth-ira";
import { useHouseholdIncomeSummary } from "@/lib/hooks/use-household-income-summary";
import { rothIraAdvice } from "@/lib/pure/contributions/roth-ira-advice";
import {
  ROTH_IRA_STEP_SHORT_LABELS,
  UNTIL_FILING_DEADLINE,
} from "@/lib/config/display-labels";

/** Verdict in a few words: the dashboard line when the advice asks nothing. */
const SHORT_VERDICT = {
  direct: "Direct OK",
  tooClose: "Too close to call",
  backdoor: "Use backdoor",
} as const;

/**
 * One line for the Household Income card: Roth IRA MAGI and, in a few words,
 * the step the advice asks for (emphasised), else the verdict (plain); the
 * detail is on the Taxes page. Without the portfolio permission, the wage AGI.
 */
export function RothIraLine({ wageAgi }: { wageAgi: number }) {
  const { available, view } = useRothIra(useHouseholdIncomeSummary());
  const j = view?.judgement ?? null;
  const action = view
    ? rothIraAdvice(view, UNTIL_FILING_DEADLINE)?.action
    : null;
  return (
    <div className="flex justify-between">
      {/* The detail is on Taxes this year → Roth IRA. */}
      <FocusLink focus={{ topic: "rothIra" }} className="hover:underline">
        {available && view ? "Roth IRA MAGI (est.)" : "AGI from wages (est.)"}
      </FocusLink>
      <span>
        {j && (
          <span className={action ? "text-primary mr-2 font-medium" : "mr-2"}>
            {action
              ? ROTH_IRA_STEP_SHORT_LABELS[action.step]
              : SHORT_VERDICT[j.verdict]}
          </span>
        )}
        {formatCurrency(available && view ? view.magi : wageAgi)}
      </span>
    </div>
  );
}
