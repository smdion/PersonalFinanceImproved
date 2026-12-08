"use client";

/** The tab's `retirementSettings.upsert`: the edit shows at once, a refused
 *  save puts the stored settings back (the app-wide error toast says why),
 *  and every save ends by re-reading them. */
import { trpc, type RouterInputs } from "@/lib/trpc";
import { useOptimisticMutation } from "@/lib/hooks/use-optimistic-mutation";
import { definedFields } from "@/lib/utils/defined-fields";
import type { UpsertSettingsMutation } from "@/components/retirement/sections/types";

type MetadataInput = RouterInputs["projection"]["getProjectionMetadata"];

export function useSettingsSave(
  metadataInput: MetadataInput,
  onSaved: () => void,
): UpsertSettingsMutation {
  const utils = trpc.useUtils();
  const metadata = utils.projection.getProjectionMetadata;
  const upsert = trpc.retirement.retirementSettings.upsert.useMutation({
    onSuccess: onSaved,
  });
  const save = useOptimisticMutation(upsert, {
    optimisticUpdate: async (newSettings) => {
      await metadata.cancel();
      const previous = metadata.getData(metadataInput);
      // A patch may carry an explicit undefined (UpsertSettingsMutation's cast): it must not overwrite.
      const defined = definedFields(newSettings);
      metadata.setData(metadataInput, (old) => {
        if (!old || !("settings" in old)) return old;
        return {
          ...old,
          settings: { ...old.settings, ...defined },
        } as typeof old;
      });
      return previous;
    },
    rollback: (previous) => metadata.setData(metadataInput, previous),
    // Every save ends by re-reading the stored settings, so an earlier
    // save's rollback can't hide a later save that succeeded.
    onSettled: () => {
      utils.retirement.invalidate();
      utils.projection.invalidate();
    },
  });
  // tRPC infers the narrow withdrawalStrategy union and drops null from optional fields, while
  // Settings mirrors the raw DB shape; buildSettingsPatch only sends fields Zod accepts.
  return save as unknown as UpsertSettingsMutation; // eslint-disable-line no-restricted-syntax
}
