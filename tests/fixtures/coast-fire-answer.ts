import type { CoastFireAnswer } from "@/lib/pure/retirement/coast-fire";

/** A Coast FIRE answer as the calculators return one: an age unless unreachable. */
export function coastFireAnswerOf(
  status: CoastFireAnswer["status"],
  coastFireAge: number | null,
): CoastFireAnswer {
  if (status === "unreachable") return { coastFireAge: null, status };
  if (coastFireAge === null) throw new Error("a reachable answer has an age");
  return { coastFireAge, status };
}
