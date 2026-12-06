/**
 * The Strategy Guide's text follows RULES § Writing: a description sentence
 * has at most 25 words, counted as the writing ratchet counts them.
 */
import { describe, it, expect } from "vitest";
import {
  WITHDRAWAL_STRATEGY_CONFIG,
  getAllStrategyKeys,
} from "@/lib/config/withdrawal-strategies";
import { longSentences } from "../lint/writing-count";

describe("Strategy Guide text", () => {
  it.each([...getAllStrategyKeys()])(
    "%s's guide has no sentence over 25 words",
    (key) => {
      const { how, strengths, weaknesses, bestFor, stabilityNote } =
        WITHDRAWAL_STRATEGY_CONFIG[key].guide;
      const text = [how, ...strengths, ...weaknesses, bestFor, stabilityNote];
      expect(text.flatMap(longSentences)).toEqual([]);
    },
  );
});
