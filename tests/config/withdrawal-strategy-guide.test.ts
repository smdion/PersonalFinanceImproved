/**
 * The Strategy Guide's text, as the panel shows it, follows RULES § Writing:
 * a description sentence has at most 25 words, counted as the writing
 * ratchet counts them.
 */
import { describe, it, expect } from "vitest";
import { getAllStrategyKeys } from "@/lib/config/withdrawal-strategies";
import { strategyGuideText } from "@/lib/config/strategy-guide-text";
import { longSentences } from "../lint/writing-count";
import { guideStrings } from "./guide-strings";

describe("Strategy Guide text", () => {
  it.each([...getAllStrategyKeys()])(
    "%s's guide has no sentence over 25 words",
    (key) => {
      const text = guideStrings(strategyGuideText(key));
      expect(text.flatMap(longSentences)).toEqual([]);
    },
  );
});
