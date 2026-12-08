/** Debt kinds: labels and the rate above which each counts as high-interest (Money Guy's
 *  line, which moves with age; Financial Order of Operations step 3, milestone foo3). The
 *  line lives here only; the milestone's note reads it. */
import type { DebtKind } from "./enum-values";

/** The age bands the line moves with: under 30, 30s, 40s, 50 and over. */
type DebtAgeBand = "20s" | "30s" | "40s" | "50+";

type DebtKindConfig = {
  label: string;
  /** High-interest above this annual rate, by age band; `0` = any balance
   *  counts, whatever its rate. */
  highInterestAbove: Record<DebtAgeBand, number>;
};

/** Car-loan line; from 50 any car loan. */
const CAR_LINE = { "20s": 0.1, "30s": 0.09, "40s": 0.08, "50+": 0 };
/** Personal, medical and other debt: the car line's rates, kept at 8% from 50
 *  (Ledgr's choice: Money Guy's page doesn't cover them). */
const OTHER_LINE = { ...CAR_LINE, "50+": 0.08 };

export const DEBT_KIND_CONFIG: Record<DebtKind, DebtKindConfig> = {
  student_loan: {
    label: "Student loan",
    highInterestAbove: { "20s": 0.06, "30s": 0.05, "40s": 0.04, "50+": 0 },
  },
  auto_loan: { label: "Car loan", highInterestAbove: CAR_LINE },
  credit_card: {
    label: "Credit card",
    highInterestAbove: { "20s": 0, "30s": 0, "40s": 0, "50+": 0 },
  },
  personal_loan: { label: "Personal loan", highInterestAbove: OTHER_LINE },
  medical: { label: "Medical", highInterestAbove: OTHER_LINE },
  other: { label: "Other", highInterestAbove: OTHER_LINE },
};

/** The age band for a person's age (whole years). */
function debtAgeBand(age: number): DebtAgeBand {
  return age < 30 ? "20s" : age < 40 ? "30s" : age < 50 ? "40s" : "50+";
}

/** Is a debt high-interest for its owner's age? Where the line is "any"
 *  (`0`) it is at any rate, or none entered; otherwise only a rate above it. */
export function isHighInterestDebt(
  kind: DebtKind,
  annualRate: number | null,
  ownerAge: number,
): boolean {
  const line = DEBT_KIND_CONFIG[kind].highInterestAbove[debtAgeBand(ownerAge)];
  return line === 0 || (annualRate !== null && annualRate > line);
}

/** Money Guy's line in words, from the table above. */
export function highInterestLineText(): string {
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const s = DEBT_KIND_CONFIG.student_loan.highInterestAbove;
  const c = DEBT_KIND_CONFIG.auto_loan.highInterestAbove;
  return `Money Guy's line moves with age: student loans above ${pct(s["20s"])} in your 20s, ${pct(s["30s"])} in your 30s, ${pct(s["40s"])} in your 40s; car loans above ${pct(c["20s"])} / ${pct(c["30s"])} / ${pct(c["40s"])}; from 50, any student or car loan; any credit card balance you carry. Personal, medical and other debt: above ${pct(OTHER_LINE["20s"])} / ${pct(OTHER_LINE["30s"])} / ${pct(OTHER_LINE["40s"])}, and ${pct(OTHER_LINE["50+"])} from 50 (Ledgr's choice).`;
}
