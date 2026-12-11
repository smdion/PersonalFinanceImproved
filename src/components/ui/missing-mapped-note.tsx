/** "N mapped cards missing": mapped budget-app accounts the app's account list lacks. */
export function MissingMappedNote({
  count,
  noun,
}: {
  count: number;
  noun: "account" | "card";
}) {
  if (count === 0) return null;
  return (
    <span
      className="text-caption ml-1 text-amber-600"
      title={`${count === 1 ? "A" : count} ${noun === "card" ? "credit card" : "cash account"}${count === 1 ? "" : "s"} you mapped ${count === 1 ? "isn't" : "aren't"} in your budget app's account list (closed, deleted or not synced yet), so ${count === 1 ? "it isn't" : "they aren't"} counted. Check your account mappings.`}
    >
      {count} mapped {count === 1 ? noun : `${noun}s`} missing
    </span>
  );
}
