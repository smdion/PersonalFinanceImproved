/**
 * Why a Simulation can't run, and what each reason tells the household. Kept apart from the
 * engine so a page that only shows the message doesn't bundle the engine.
 */

/** Why a Simulation can't run: its preset is missing, there are no asset
 *  classes to draw returns from, no glide path to mix them by age, a
 *  glide-path age off 100%, or correlations no set of returns can have. */
export type SimulationNotConfigured =
  keyof typeof SIMULATION_NOT_CONFIGURED_MESSAGE;

/** What each not-configured state tells the household. */
export const SIMULATION_NOT_CONFIGURED_MESSAGE = {
  no_presets:
    "No simulation preset: the preset this runs on is missing, so the simulation can't run.",
  no_asset_classes:
    "No asset classes: the simulation has no returns to draw from, so it can't run.",
  no_glide_path:
    "No glide path: this preset has no mix by age, so the simulation can't run.",
  glide_path_mismatch:
    "The glide path doesn't add up to 100% at every age (an asset class may be inactive), so the simulation can't run.",
  correlations_not_psd:
    "The asset-class correlations contradict each other (the matrix isn't positive semidefinite), so the simulation can't run.",
};
