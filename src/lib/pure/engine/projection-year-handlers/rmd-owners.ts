/** RMD Spending's owners: each person's part of the retirement balance, age and RMD start age. */
import { isRetirementMoney } from "@/lib/config/account-types";
import { ageInYear } from "../../../utils/date";
import { safeDivide } from "../../../utils/math";
import type { RmdOwnerShare } from "../types/spending-strategy";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** Each person holding a Retirement part (an emptied one too; everyone when none is held), with
 *  the retirement balance split by what their parts hold. A joint, ownerless or unknown owner's
 *  part counts toward the older owner, unlike the legal RMD's owner (`rmdOwnerOf`). */
export function rmdOwnersOf(
  ctx: Pick<
    ProjectionContext,
    "indAccounts" | "indKey" | "rmdStartAgeByPerson"
  >,
  partBalances: ProjectionLoopState["indBalance"],
  year: number,
  retirementBalance: number,
): () => RmdOwnerShare[] {
  const people = [...ctx.rmdStartAgeByPerson];
  if (people.length === 0) return () => [];
  const older = people.reduce((a, b) =>
    b[1].birthYear < a[1].birthYear ? b : a,
  )[0];
  const ownerOf = (id: number | undefined) =>
    id != null && ctx.rmdStartAgeByPerson.has(id) ? id : older;
  return () => {
    const parts = ctx.indAccounts
      .filter((part) => isRetirementMoney(part.parentCategory))
      .map((part) => {
        const balance = partBalances.get(ctx.indKey(part));
        if (balance === undefined)
          throw new Error(`no balance for account part ${part.name}`);
        return {
          owner: ownerOf(part.ownerPersonId),
          balance: Math.max(0, balance),
        };
      });
    const heldBy = (id: number) =>
      parts.reduce((sum, p) => (p.owner === id ? sum + p.balance : sum), 0);
    const total = parts.reduce((sum, p) => sum + p.balance, 0);
    // Shares of the retirement balance, so one owner holds it to the cent.
    return people
      .filter(([id]) => parts.length === 0 || parts.some((p) => p.owner === id))
      .map(([id, person]) => ({
        balance: retirementBalance * safeDivide(heldBy(id), total, 0),
        age: ageInYear(person.birthYear, year),
        startAge: person.startAge,
      }));
  };
}
