/**
 * Early access (Rule of 55 / Roth ordering) for the Tax Buckets tool. Each slice carries
 * separate `penaltyFree` and `taxFree` flags: Rule of 55 makes Traditional 401k money
 * penalty-free but still taxable.
 */
import {
  RULE_OF_55_AGE,
  PENALTY_FREE_AGE,
  ROTH_CONVERSION_SEASONING_YEARS,
  HSA_NON_MEDICAL_PENALTY_AGE,
  HSA_NON_MEDICAL_PENALTY_RATE,
} from "@/lib/constants";
import type { EarlyAccessRule } from "@/lib/config/account-types.types";
import { assertNever } from "@/lib/utils/assert-never";
import { formatPercent } from "@/lib/utils/percent";
import { roundToCents } from "@/lib/utils/math";

/** One conversion's basis still in a Roth IRA. Its tax year starts its own
 *  five-year clock (IRC 408A(d)(3)(F); Reg. 1.408A-6 A-5(c)). */
export type ConversionLayer = { year: number; amount: number };

/** A stored conversion total as one layer at its latest conversion year, or with none on
 *  record at its row's year (the latest it can be, so its clock runs no earlier than the
 *  real one). */
export function conversionLayersOf(stored: {
  year: number;
  conversionBasis: number;
  latestConversionYear: number | null;
}): ConversionLayer[] {
  const year = stored.latestConversionYear ?? stored.year;
  return stored.conversionBasis !== 0
    ? [{ year, amount: stored.conversionBasis }]
    : [];
}

/** The conversion basis the layers hold, in cents. */
export function conversionBasisOf(basis: {
  conversionLayers: readonly ConversionLayer[];
}): number {
  return roundToCents(
    basis.conversionLayers.reduce((sum, layer) => sum + layer.amount, 0),
  );
}

/** Whether a conversion's five-year clock has run by `year`. */
function isSeasoned(layer: ConversionLayer, year: number): boolean {
  return year - layer.year >= ROTH_CONVERSION_SEASONING_YEARS;
}

/** A conversion layer in a year, and whether its five-year clock has run. */
export type ClockedLayer = ConversionLayer & { seasoned: boolean };

/** A Roth's basis in the order it comes out, by the 10% before 59½ in
 *  `year`: contribution basis (free), then conversions oldest first, each
 *  free once its clock has run (IRC 408A(d)(3)(F)). */
export type BasisByClock = {
  contributionBasis: number;
  layers: ClockedLayer[];
};

export function basisByClockOf(
  basis: {
    contributionBasis: number;
    conversionLayers: readonly ConversionLayer[];
  },
  year: number,
): BasisByClock {
  return {
    contributionBasis: basis.contributionBasis,
    layers: basis.conversionLayers
      .filter((layer) => layer.amount > 0)
      .map((layer) => ({ ...layer, seasoned: isSeasoned(layer, year) })),
  };
}

export type SeparationSource = "explicit" | "derived" | "active" | "no_data";

type SeparationResolution = {
  /** Year the person actually separated from this account's employer; null when still
   *  employed there or unknown. Never a planned future year: Rule of 55 needs a real one. */
  year: number | null;
  source: SeparationSource;
};

/**
 * Separation year for a 401k/403b "now": the user-set `separationDate`, else linked jobs'
 * `endDate`s already past at `currentDate`. A linked job with no or a future `endDate` is
 * `source: "active"` (still employed), not a data gap.
 */
export function resolveSeparationYear(input: {
  explicitSeparationYear: number | null;
  linkedJobs: { endDate: Date | null; isSpeculative: boolean }[];
  currentDate: Date;
}): SeparationResolution {
  if (input.explicitSeparationYear != null) {
    return { year: input.explicitSeparationYear, source: "explicit" };
  }
  // Include inactive jobs and links: a separated employer's job looks inactive,
  // and it's exactly the evidence Rule of 55 needs.
  const candidateJobs = input.linkedJobs.filter((j) => !j.isSpeculative);
  if (candidateJobs.length === 0) {
    return { year: null, source: "no_data" };
  }
  // getFullYear(): endDate is a date-only DB column parsed as local midnight
  // (parseLocalDateOnly, early-access-inputs.ts), so local time reads its year.
  const endedYears = candidateJobs
    .filter((j) => j.endDate != null && j.endDate <= input.currentDate)
    .map((j) => j.endDate!.getFullYear());
  if (endedYears.length === 0) {
    return { year: null, source: "active" };
  }
  return { year: Math.max(...endedYears), source: "derived" };
}

/** Rule of 55: separating from the plan's employer in or after the year the person
 *  turns 55 grants permanent penalty-free access to that plan, current job or not.
 *  Only meaningful once separation has happened (see resolveSeparationYear). */
export function isRuleOf55Eligible(
  separationYear: number,
  birthYear: number,
): boolean {
  return separationYear - birthYear >= RULE_OF_55_AGE;
}

/** The calendar year a still-employed owner leaves this plan's employer, for Rule of 55 and the
 *  RMD's still-working exception: the linked job's known end, capped at their retirement year.
 *  Null when neither is known: each rule then takes the year it asks about. */
export function projectedSeparationYear(
  now: {
    source: SeparationSource;
    knownFutureSeparationYear: number | null;
  } | null,
  ownerRetirementYear: number | undefined,
): number | null {
  if (now?.source !== "active") return null;
  const known = now.knownFutureSeparationYear;
  if (ownerRetirementYear === undefined) return known;
  return Math.min(known ?? ownerRetirementYear, ownerRetirementYear);
}

export type EarlyAccessSlice = {
  label: string;
  amount: number;
  penaltyFree: boolean;
  taxFree: boolean;
};

/**
 * Sum of the leading, contiguous penalty-free slices in the account's release order: an
 * unseasoned Roth conversion slice blocks every slice behind it. Shared with the Tax Buckets UI.
 */
export function penaltyFreePrefixAmount(slices: EarlyAccessSlice[]): number {
  let sum = 0;
  for (const s of slices) {
    if (!s.penaltyFree) break;
    sum += s.amount;
  }
  return roundToCents(sum);
}

/** Brokerage: always accessible without penalty (no age/employer gate at
 *  all); only the gain portion is taxable. */
export function computeBrokerageAccess(
  balance: number,
  costBasis: number,
): EarlyAccessSlice[] {
  const basis = Math.min(costBasis, balance);
  const growth = balance - basis;
  return [
    { label: "Cost basis", amount: basis, penaltyFree: true, taxFree: true },
    { label: "Growth", amount: growth, penaltyFree: true, taxFree: false },
  ];
}

/** Traditional IRA: no Rule-of-55 equivalent (SEPP/72(t) only, out of scope
 *  for v1) — a flat age-59½ gate, always taxable as ordinary income. */
export function computeTraditionalIraAccess(
  balance: number,
  age59HalfMet: boolean,
): EarlyAccessSlice[] {
  return [
    {
      label: "Traditional IRA",
      amount: balance,
      penaltyFree: age59HalfMet,
      taxFree: false,
    },
  ];
}

/** Traditional (preTax) slice of a 401k/403b: always taxable; penalty-free once Rule of 55
 *  applies to this account or at 59½ (same gate as its Roth slice: it frees the whole plan). */
export function computeEmployerPlanPreTaxAccess(
  balance: number,
  age59HalfMet: boolean,
  ruleOf55Eligible: boolean,
): EarlyAccessSlice[] {
  return [
    {
      label: "Traditional",
      amount: balance,
      penaltyFree: ruleOf55Eligible || age59HalfMet,
      taxFree: false,
    },
  ];
}

/** Roth sub-election of a 401k/403b, pro-rata: basis is realized only as a fraction of a
 *  full distribution. Both fractions share the plan's penalty-free gate; only the basis
 *  fraction is tax-free. */
export function computeEmployerPlanRothAccess(
  balance: number,
  age59HalfMet: boolean,
  ruleOf55Eligible: boolean,
  enteredBasis: number,
): EarlyAccessSlice[] {
  const penaltyFree = ruleOf55Eligible || age59HalfMet;
  const basisFraction = balance > 0 ? Math.min(enteredBasis, balance) : 0;
  const growthFraction = balance - basisFraction;
  return [
    {
      label: "Basis (pro-rata — realized only on a full distribution)",
      amount: basisFraction,
      penaltyFree,
      taxFree: true,
    },
    {
      label: "Growth (pro-rata)",
      amount: growthFraction,
      penaltyFree,
      taxFree: false,
    },
  ];
}

/** Roth IRA ordering: contribution basis free always; conversions tax-free and out first in,
 *  first out, each penalty-free after its own 5-year clock or at 59½ (IRC 408A(d)(3)(F); Reg.
 *  1.408A-6 A-5, A-8); growth needs 59½ for both flags ("qualified" approximated by age alone). */
export function computeRothIraAccess(input: {
  balance: number;
  age59HalfMet: boolean;
  currentYear: number;
  contributionBasis: number;
  /** Conversion basis by conversion, oldest first. */
  conversionLayers: readonly ConversionLayer[];
}): EarlyAccessSlice[] {
  const { balance, currentYear, contributionBasis } = input;
  const cappedContribution = Math.max(0, Math.min(contributionBasis, balance));
  const qualified = input.age59HalfMet;
  const slices: EarlyAccessSlice[] = [
    {
      label: "Contribution basis",
      amount: cappedContribution,
      penaltyFree: true,
      taxFree: true,
    },
  ];
  // Oldest conversions first, capped at what the balance holds past the
  // contributions; neighbours on the same side of their clock share a slice.
  let room = balance - cappedContribution;
  let conversionTotal = 0;
  for (const layer of input.conversionLayers) {
    const amount = Math.max(0, Math.min(layer.amount, room));
    if (amount <= 0) continue;
    room -= amount;
    conversionTotal += amount;
    // The 5-year conversion penalty applies only under 59½.
    const penaltyFree = isSeasoned(layer, currentYear) || qualified;
    const last = slices[slices.length - 1]!;
    if (slices.length > 1 && last.penaltyFree === penaltyFree) {
      last.amount += amount;
    } else {
      slices.push({
        label: "Conversion basis",
        amount,
        penaltyFree,
        taxFree: true,
      });
    }
  }
  slices.push({
    label: "Growth",
    amount: balance - cappedContribution - conversionTotal,
    penaltyFree: qualified,
    taxFree: qualified,
  });
  return slices;
}

/**
 * One sentence for every surface showing an HSA draw: the engine treats each as non-medical
 * spending (as `computeHsaAccess` does), which can overstate tax.
 */
export const HSA_DRAW_TREATMENT = `Projected as non-medical: taxed as ordinary income, plus a ${formatPercent(HSA_NON_MEDICAL_PENALTY_RATE)} penalty through the year you turn ${HSA_NON_MEDICAL_PENALTY_AGE} (the projection can't see your birthday, so it counts that whole year as before ${HSA_NON_MEDICAL_PENALTY_AGE}). Money you spend on qualified medical costs would be tax- and penalty-free at any age, which the projection doesn't model, so it may overstate the tax.`;

/** Whether an HSA's non-medical draws are penalty-free at a plan year's age
 *  (age at Dec 31): the year someone turns 65 counts as before it, the
 *  cautious side, so from the year after. */
function hsaPenaltyFreeAt(age: number): boolean {
  return age > HSA_NON_MEDICAL_PENALTY_AGE;
}

/** HSA, modeled as non-medical spending (medical tax-free use not assumed): like a
 *  Traditional IRA, penalty-free after the year of 65 and always ordinary income; no basis split. */
export function computeHsaAccess(
  balance: number,
  currentAge: number,
): EarlyAccessSlice[] {
  return [
    {
      label: "HSA (non-medical spending in retirement)",
      amount: balance,
      penaltyFree: hsaPenaltyFreeAt(currentAge),
      taxFree: false,
    },
  ];
}

/** One account's slices under its type's early-access rule; null for a rule
 *  with no age or employer gate, where the whole balance is penalty-free. */
export function earlyAccessSlices(
  rule: EarlyAccessRule,
  account: SliceAccount,
): EarlyAccessSlice[] | null {
  const { balance, currentAge, age59HalfMet, isRoth, ruleOf55Met } = account;
  switch (rule) {
    case "ira_59_half":
      return isRoth
        ? computeRothIraAccess(account)
        : computeTraditionalIraAccess(balance, age59HalfMet);
    case "employer_plan":
      return isRoth
        ? computeEmployerPlanRothAccess(
            balance,
            age59HalfMet,
            ruleOf55Met,
            account.contributionBasis + conversionBasisOf(account),
          )
        : computeEmployerPlanPreTaxAccess(balance, age59HalfMet, ruleOf55Met);
    case "hsa_non_medical":
      return computeHsaAccess(balance, currentAge);
    case "none":
      return null;
    default:
      return assertNever(rule);
  }
}

/** One account's year, as its slices read it. */
export type SliceAccount = {
  balance: number;
  /** Age at Dec 31 (the HSA's 65). */
  currentAge: number;
  /** 59½ is met for the year's draws. */
  age59HalfMet: boolean;
  currentYear: number;
  isRoth: boolean;
  /** This account's Rule of 55 result for the year (employer plans). */
  ruleOf55Met: boolean;
  contributionBasis: number;
  conversionLayers: readonly ConversionLayer[];
};

/** Tax Buckets' slices for one account: `earlyAccessSlices` under the type's
 *  rule, 59½ by the year's age (its people carry no birth month); a type with
 *  no rule shows its cost-basis split, if it has one. */
export function accountAccessSlices(
  rule: EarlyAccessRule,
  account: Omit<SliceAccount, "age59HalfMet">,
  costBasis: number | null,
): EarlyAccessSlice[] {
  const age59HalfMet = account.currentAge >= PENALTY_FREE_AGE;
  const slices = earlyAccessSlices(rule, { ...account, age59HalfMet });
  if (slices) return slices;
  return costBasis != null
    ? computeBrokerageAccess(account.balance, costBasis)
    : [];
}

/** A plain age gate (no separation concept); an employer plan shows its
 *  Rule of 55 status instead. */
export type AgeThresholdStatus = { thresholdAge: number; eligible: boolean };

/** The plain age gate of a type's early-access rule at `age`, Tax Buckets'
 *  year age; null for an employer plan and a type with no rule. */
export function ageThresholdStatusOf(
  rule: EarlyAccessRule,
  age: number,
): AgeThresholdStatus | null {
  const thresholdAge =
    rule === "ira_59_half"
      ? PENALTY_FREE_AGE
      : rule === "hsa_non_medical"
        ? HSA_NON_MEDICAL_PENALTY_AGE
        : null;
  if (thresholdAge == null) return null;
  return {
    thresholdAge,
    eligible:
      rule === "hsa_non_medical" ? hsaPenaltyFreeAt(age) : age >= thresholdAge,
  };
}
