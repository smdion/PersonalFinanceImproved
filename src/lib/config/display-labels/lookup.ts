// The generic lookup for any label map.

/** Generic label lookup with fallback to key. */
export function displayLabel(map: Record<string, string>, key: string): string {
  return map[key] ?? key;
}
