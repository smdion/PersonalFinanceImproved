/** The Coast FIRE headline as one sentence, for the Contributions note and the advisor report;
 *  apart from the headline so the pages that word it otherwise don't bundle the sentences. */
import { RETIRED_PLAN_FAILS } from "@/lib/config/display-labels";
import { COAST_FIRE_SENTENCES } from "@/lib/config/display-labels/coast-fire-sentences";
import type { CoastFireHeadline } from "./coast-fire-headline";

/** The Retirement card's headline as a sentence: marked Baseline's until the Simulation runs;
 *  empty when there is no answer yet. */
export function coastFireSentence(
  headline: CoastFireHeadline,
  stopLabel: (age: number) => string,
): string {
  const sentences = COAST_FIRE_SENTENCES;
  const when = (age: number | "already") =>
    age === "already" ? sentences.today : sentences.inYear(stopLabel(age));
  switch (headline.kind) {
    case "baseline":
      return sentences.baseline(when(headline.answer));
    case "already":
      return sentences.both(when("already"));
    case "age":
    case "stopTodayFails":
      return sentences.both(when(headline.age));
    case "notReachable":
      if (headline.why === "retiredPlanFails") return RETIRED_PLAN_FAILS;
      return headline.why === "simulatedFails"
        ? sentences.simulatedFails
        : sentences.needsContributions;
    case "none":
      return "";
  }
}
