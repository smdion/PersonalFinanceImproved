import type { SimulationInputs } from "./mc-simulation-types";
import { wholeToDecimal } from "@/components/retirement/sections/helpers";

/** The glide path editor's rows: each asset class's percent as typed text. */
export type GlidePathDraft = {
  age: number;
  allocations: Record<number, string>;
}[];

/** The stored glide path as editor rows, each class's share as a whole percent. */
export function glidePathDraft(inputs: SimulationInputs): GlidePathDraft {
  return inputs.glidePath.map((gp) => ({
    age: gp.age,
    allocations: Object.fromEntries(
      inputs.assetClasses.map((ac) => [
        ac.id,
        ((gp.allocations[ac.id] ?? 0) * 100).toFixed(0),
      ]),
    ),
  }));
}

/** The edited percents as decimals; a cleared cell keeps its stored allocation. */
export function appliedGlidePath(
  draft: GlidePathDraft,
  stored: SimulationInputs["glidePath"],
) {
  return draft.map((gp) => {
    const kept = stored.find((s) => s.age === gp.age)?.allocations ?? {};
    const allocations: Record<number, number> = {};
    for (const [id, v] of Object.entries(gp.allocations)) {
      const decimal = wholeToDecimal(v);
      const value = decimal === null ? kept[Number(id)] : Number(decimal);
      if (value !== undefined) allocations[Number(id)] = value;
    }
    return { age: gp.age, allocations };
  });
}
