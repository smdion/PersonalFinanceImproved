/** Whether a value is a time zone this runtime knows (an IANA name Intl accepts). No imports, so
 *  the migrator bundle can read it too. */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
