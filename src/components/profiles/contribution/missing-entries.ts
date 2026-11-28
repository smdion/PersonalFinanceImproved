/** Which entries a profile's screen shows as missing: the read left them out (`missing`). */
import { CONTRIBUTION_AMOUNT_FIELDS } from "@/lib/config/active-field-labels";
import type { ProfileDetail } from "./account-row-types";

/** What a cell with no amount shows: "Missing" when the read left it out. */
export function unsetLabel(
  ...args: Parameters<typeof isMissingEntry>
): "Missing" | "Not set" {
  return isMissingEntry(...args) ? "Missing" : "Not set";
}

/** Whether the read left out `id`'s entry of `bucket`, or its amount or method. */
export function isMissingEntry(
  profile: Pick<ProfileDetail, "missing">,
  bucket: ProfileDetail["missing"][number]["bucket"],
  id: number,
): boolean {
  return profile.missing.some(
    (m) =>
      m.bucket === bucket &&
      m.id === String(id) &&
      (m.fields === null ||
        m.fields.some((f) => CONTRIBUTION_AMOUNT_FIELDS.includes(f))),
  );
}
