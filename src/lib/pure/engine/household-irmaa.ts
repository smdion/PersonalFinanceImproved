import { getIrmaaPartBCost } from "../../config/irmaa-tables";
import { reachesAgeRule } from "../household/age";
import type { EnginePerson } from "./types/engine-person";
import { checkIrmaa, type IrmaaInput } from "./irmaa-check";

/** The household's IRMAA: `checkIrmaa`'s per-person cost for each person 65+ on Part D, the
 *  tier's Part B part for each one off it (20 CFR 418.1101(a)); a tier with no split charges
 *  them the whole surcharge, with a note. The caller picks the MAGI and the conversion. */
export function checkHouseholdIrmaa(
  input: Omit<IrmaaInput, "anyPersonAge65"> & {
    personsAge65Plus: number;
    /** Of `personsAge65Plus`, the people not on Part D. */
    personsAge65PlusWithoutPartD: number;
  },
): ReturnType<typeof checkIrmaa> {
  const { personsAge65Plus, personsAge65PlusWithoutPartD, ...rest } = input;
  if (personsAge65PlusWithoutPartD > personsAge65Plus)
    throw new Error(
      `IRMAA: ${personsAge65PlusWithoutPartD} people 65+ off Part D, but only ${personsAge65Plus} people 65+`,
    );
  const perPerson = checkIrmaa({
    ...rest,
    anyPersonAge65: personsAge65Plus > 0,
  });
  const withoutPartD = personsAge65PlusWithoutPartD;
  const partB =
    withoutPartD > 0 && perPerson.irmaaCost > 0 && rest.filingStatus
      ? getIrmaaPartBCost(
          rest.projectedMagi,
          rest.filingStatus,
          rest.irmaaBrackets,
        )
      : perPerson.irmaaCost;
  const warnings = [...perPerson.warnings];
  if (partB === null)
    warnings.push(
      `IRMAA: the ${rest.magiTaxYear} MAGI's tier has no Part B/Part D split, so the full surcharge is charged for ${withoutPartD === 1 ? "the person" : `the ${withoutPartD} people`} not on Part D`,
    );
  return {
    irmaaCost:
      perPerson.irmaaCost * (personsAge65Plus - withoutPartD) +
      (partB ?? perPerson.irmaaCost) * withoutPartD,
    warnings,
  };
}

/** How many of the household's people reach Medicare's age in `year` and
 *  aren't on Part D. */
export function countMedicareWithoutPartD(
  people: readonly Pick<EnginePerson, "birthYear" | "medicarePartD">[],
  year: number,
): number {
  return people.filter(
    (p) => !p.medicarePartD && reachesAgeRule(p.birthYear, "medicare", year),
  ).length;
}
