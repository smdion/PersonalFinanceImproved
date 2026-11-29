/** Which entries a profile's screen shows as missing: the read left them out (`missing`). */
import { amountLeftOut } from "@/lib/config/active-field-labels";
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
  return amountLeftOut(profile.missing, bucket, id);
}
