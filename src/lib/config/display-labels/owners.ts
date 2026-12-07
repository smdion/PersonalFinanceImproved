// Owner labels: what a page shows, and an account label names, for an owner.

/** An account owned jointly, with no single owner. */
export const JOINT_OWNER_LABEL = "Joint";

/** An owner id that names no one among the household's people. */
export const OWNER_NOT_FOUND_LABEL = "Owner not found";

/** A save refused for a person not among the household's people; `saved`
 *  names what isn't saved. */
export function personNotFoundRefusal(saved: string): string {
  return `The person chosen isn't among the household's people, so ${saved} isn't saved. Choose one of the household's people.`;
}
