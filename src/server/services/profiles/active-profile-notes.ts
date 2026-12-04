/** The projection's notes for a run on the active profiles whose saved active id found no row. */
import { activeProfileNotes } from "@/server/data/active-profile";
import type { RetirementData } from "@/server/services/projection/engine-payload/load";

/** A note per kind the run reads from the active setting (no id of its own)
 *  whose saved id names no profile, or isn't an id. */
export function activeProfileRunNotes(
  data: RetirementData,
  opts: { contributionProfileId?: number; salaryProfileId?: number },
): string[] {
  const rows = data.allAppSettings;
  return [
    ...(opts.contributionProfileId === undefined
      ? activeProfileNotes(rows, "contribution", !!data.contributionProfileRow)
      : []),
    ...(opts.salaryProfileId === undefined
      ? activeProfileNotes(rows, "salary", !!data.salaryProfileRow)
      : []),
  ];
}
