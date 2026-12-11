/**
 * `buildSettingsPatch`: a `retirementSettings.upsert` call's payload.
 */
import type { Settings, SettingsPatch, UpsertSettingsInput } from "./types";

/**
 * The row's person and profile, with `patch` on top. No stored value is sent
 * back, so one outside its save range can't refuse the save.
 */
export function buildSettingsPatch(
  current: Settings,
  patch: SettingsPatch,
): UpsertSettingsInput {
  return {
    personId: current.personId,
    // Always forwarded so the write scopes to the profile these values came
    // from, not the active one; retirementSettings.upsert
    // (routers/retirement/settings.ts) says why the key's presence matters.
    profileId: current.profileId,
    ...patch,
  };
}
