"use client";

import { FormError } from "@/components/ui/form-error";
import { UnknownTypeNotes } from "@/components/ui/unknown-type-notes";

type BracketSave = {
  error: { message: string } | null;
  data?: { warning: string | null } | undefined;
};

/** What the last withholding-table saves said: a refusal (a row below 0), or
 *  the warning a saved table carries when its rows don't continue. */
export function BracketSaveNotes({ saves }: { saves: readonly BracketSave[] }) {
  const errors = saves.flatMap((s) => (s.error ? [s.error.message] : []));
  const warnings = saves.flatMap((s) =>
    s.data?.warning ? [s.data.warning] : [],
  );
  return (
    <>
      {errors.map((message) => (
        <FormError key={message} message={message} className="mb-3" />
      ))}
      <UnknownTypeNotes notes={warnings} />
    </>
  );
}
