/** The Strategy Guide's text as the panel shows it: each `{key}` in a guide
 *  string names one of the strategy's param fields and reads as its default. */
import {
  WITHDRAWAL_STRATEGY_CONFIG,
  type WithdrawalStrategyType,
} from "./withdrawal-strategies";
import { formatParamValue } from "./param-value-format";

/** A strategy's guide, its defaults filled in. A key the strategy has no
 *  field for is a config error and throws (every strategy is tested). */
export function strategyGuideText(key: WithdrawalStrategyType) {
  const config = WITHDRAWAL_STRATEGY_CONFIG[key];
  const fields: readonly {
    key: string;
    type: "percent" | "number" | "boolean";
    default: number | boolean;
  }[] = config.paramFields;
  const fill = (text: string) =>
    text.replace(/\{(\w+)\}/g, (_, name: string) => {
      const field = fields.find((f) => f.key === name);
      if (!field) throw new Error(`${key}'s guide names no field "${name}"`);
      return formatParamValue(field, field.default);
    });
  const { guide } = config;
  return {
    how: fill(guide.how),
    strengths: guide.strengths.map(fill),
    weaknesses: guide.weaknesses.map(fill),
    bestFor: fill(guide.bestFor),
    stabilityNote: fill(guide.stabilityNote),
  };
}
