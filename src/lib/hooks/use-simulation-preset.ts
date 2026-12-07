"use client";

/**
 * The Retirement page's Simulation preset. Admins save it to the household's
 * settings; anyone else keeps it for this visit (viewers can't write settings).
 */
import { useCallback, useSyncExternalStore } from "react";
import { usePersistedSetting } from "@/lib/hooks/use-persisted-setting";
import { useUser, isAdmin } from "@/lib/context/user-context";
import { SK_SIMULATION_PRESET } from "@/lib/constants/settings-keys";
import {
  DEFAULT_SIMULATION,
  SIMULATION_PRESET_KEYS,
  type SimulationPresetKey,
} from "@/lib/constants";
import { oneOf } from "@/lib/hooks/browser-storage";

const isPresetKey = oneOf(SIMULATION_PRESET_KEYS);

let viewerChoice: SimulationPresetKey | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useSimulationPreset(): [
  SimulationPresetKey,
  (preset: SimulationPresetKey) => void,
] {
  const canSave = isAdmin(useUser());
  const [saved, setSaved] = usePersistedSetting<SimulationPresetKey>(
    SK_SIMULATION_PRESET,
    DEFAULT_SIMULATION.preset,
    { fits: isPresetKey },
  );
  const choice = useSyncExternalStore(
    subscribe,
    () => viewerChoice,
    () => null,
  );
  const setPreset = useCallback(
    (preset: SimulationPresetKey) => {
      if (canSave) return setSaved(preset);
      viewerChoice = preset;
      listeners.forEach((l) => l());
    },
    [canSave, setSaved],
  );
  return [(canSave ? null : choice) ?? saved, setPreset];
}
