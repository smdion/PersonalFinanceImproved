import { maskAmountsInText } from "@/lib/utils/format";

/** Lines with a React key that stays unique when two lines read the same. */
export function keyedLines(
  lines: readonly string[],
): { key: string; text: string }[] {
  const seen = new Map<string, number>();
  return lines.map((text) => {
    const occurrence = seen.get(text) ?? 0;
    seen.set(text, occurrence + 1);
    return { key: `${text}#${occurrence}`, text };
  });
}

/** One yellow line per warning. */
export function WarningLines({ warnings }: { warnings: readonly string[] }) {
  return keyedLines(warnings).map(({ key, text }) => (
    <p key={key} className="text-sm text-yellow-800">
      {maskAmountsInText(text)}
    </p>
  ));
}
