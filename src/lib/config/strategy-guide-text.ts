/** The Strategy Guide's text and the param tooltips as the panels show them: each `{key}` in a
 *  string names one of the strategy's param fields and reads as its default. */
import {
  WITHDRAWAL_STRATEGY_CONFIG,
  type WithdrawalStrategyType,
} from "./withdrawal-strategies";
import { formatParamValue } from "./param-value-format";

/** A strategy's `text` with each `{key}` read as that param field's default. A key the strategy
 *  has no field for is a config error and throws (every strategy is tested). */
export function paramText(
  text: string,
  strategy: {
    label: string;
    paramFields: readonly {
      key: string;
      type: "percent" | "number" | "boolean";
      default: number | boolean;
    }[];
  },
): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const field = strategy.paramFields.find((f) => f.key === name);
    if (!field)
      throw new Error(`${strategy.label}'s text names no field "${name}"`);
    return formatParamValue(field, field.default);
  });
}

/** A strategy's guide, its defaults filled in. */
export function strategyGuideText(key: WithdrawalStrategyType) {
  const config = WITHDRAWAL_STRATEGY_CONFIG[key];
  const fill = (text: string) => paramText(text, config);
  const { guide } = config;
  return {
    how: fill(guide.how),
    strengths: guide.strengths.map(fill),
    weaknesses: guide.weaknesses.map(fill),
    bestFor: fill(guide.bestFor),
    stabilityNote: fill(guide.stabilityNote),
  };
}
