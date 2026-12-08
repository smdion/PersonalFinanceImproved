/**
 * `buildSettingsPatch`: the 5 anchor fields every `retirementSettings.upsert` call must send
 * (personId, retirementAge, endAge, returnAfterRetirement, salaryAnnualIncrease).
 */
import type { Settings, SettingsPatch, UpsertSettingsInput } from "./types";

/**
 * The 5 anchor fields from `current`, with `patch` on top. The inflation rate
 * goes only when edited, so a stored one outside its range can't refuse the save.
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
    retirementAge: current.ownRetirementAge,
    endAge: current.ownEndAge,
    returnAfterRetirement: current.returnAfterRetirement,
    salaryAnnualIncrease: current.salaryAnnualIncrease,
    ...patch,
  };
}
