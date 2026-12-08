import type { SimulationInputs } from "./mc-simulation-types";
import type { Dispatch, SetStateAction } from "react";
import { GlidePathTable } from "./mc-glide-path";
import {
  appliedGlidePath,
  glidePathDraft,
  type GlidePathDraft,
} from "./glide-path-draft";

export type GlidePathSectionProps = {
  draftGlidePath: GlidePathDraft;
  editingGlidePath: boolean;
  inputs: SimulationInputs;
  onGlidePathChange:
    | ((
        entries: { age: number; allocations: Record<number, number> }[],
      ) => void)
    | undefined;
  setDraftGlidePath: Dispatch<SetStateAction<GlidePathDraft>>;
  setEditingGlidePath: Dispatch<SetStateAction<boolean>>;
};

export function GlidePathSection({
  draftGlidePath,
  editingGlidePath,
  inputs,
  onGlidePathChange,
  setDraftGlidePath,
  setEditingGlidePath,
}: GlidePathSectionProps) {
  return (
    <>
      {inputs.glidePath.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <div className="text-label text-muted font-medium">
              Glide Path (allocation shifts with age)
            </div>
            {onGlidePathChange && !editingGlidePath && (
              <button
                type="button"
                onClick={() => {
                  setDraftGlidePath(glidePathDraft(inputs));
                  setEditingGlidePath(true);
                }}
                className="text-caption text-blue-600 underline hover:text-blue-800"
              >
                Edit
              </button>
            )}
            {editingGlidePath && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingGlidePath(false)}
                  className="text-caption text-muted hover:text-secondary underline"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onGlidePathChange?.(
                      appliedGlidePath(draftGlidePath, inputs.glidePath),
                    );
                    setEditingGlidePath(false);
                  }}
                  className="text-caption font-medium text-blue-600 underline hover:text-blue-800"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
          <GlidePathTable
            draftGlidePath={draftGlidePath}
            editingGlidePath={editingGlidePath}
            inputs={inputs}
            setDraftGlidePath={setDraftGlidePath}
          />
        </div>
      )}
    </>
  );
}
