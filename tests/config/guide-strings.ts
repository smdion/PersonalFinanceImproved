/** Every string in a Strategy Guide: its text fields and each list item. */
export const guideStrings = (guide: object): string[] =>
  Object.values(guide).flatMap((v: unknown) =>
    typeof v === "string" ? [v] : Array.isArray(v) ? v.map(String) : [],
  );
