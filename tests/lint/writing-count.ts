/** RULES § Writing's sentence counter: the writing ratchet and the tests that
 *  hold user-visible text to its limit read the same one. */

/** The most words a description sentence has. */
export const SENTENCE_WORD_LIMIT = 25;

/** A prose paragraph's sentences: a break after `.`, `!` or `?` before a word
 *  that doesn't start lowercase. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[^a-z\s])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The words in a sentence: tokens with a letter, a digit or `$`. */
export const wordCount = (sentence: string) =>
  sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}$]/u.test(w)).length;

/** The sentences of `text` over the limit. */
export const longSentences = (text: string) =>
  splitSentences(text).filter((s) => wordCount(s) > SENTENCE_WORD_LIMIT);
