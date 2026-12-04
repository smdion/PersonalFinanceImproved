import React from "react";
import type {
  PERF_CATEGORY_RETIREMENT,
  PerfCategory,
} from "@/lib/config/display-labels";
import type { PerfCheck } from "@/lib/pure/investments/performance-checks";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";
import type {
  AcceptedChecks,
  PerfField,
} from "@/lib/pure/investments/performance-annotations";

export type EditingCell = {
  type: "annual" | "account" | "master" | "basis";
  id: number;
  field: string;
} | null;

type LifetimeField =
  "lifetimeGains" | "lifetimeContributions" | "lifetimeMatch";

/** A row with its own lifetime: an account-type category or Portfolio. */
export type CategoryAnnualRow = {
  id: number;
  year: number;
  category: Exclude<PerfCategory, typeof PERF_CATEGORY_RETIREMENT>;
  beginningBalance: number;
  totalContributions: number;
  yearlyGainLoss: number;
  endingBalance: number;
  annualReturnPct: number | null;
  employerContributions: number;
  distributions: number;
  fees: number;
  rollovers: number;
  lifetimeGains: number;
  lifetimeContributions: number;
  lifetimeMatch: number;
  isCurrentYear: boolean;
  isFinalized: boolean;
  /** Holds money that no account row of its year counts (flagUncountedRows). */
  uncountedByAccounts: boolean;
};

/** A Retirement rollup row: no lifetime of its own, since its categories'
 *  stored lifetimes don't split by parent. */
export type RetirementAnnualRow = Omit<
  CategoryAnnualRow,
  "category" | LifetimeField
> & { category: typeof PERF_CATEGORY_RETIREMENT } & Record<LifetimeField, null>;

export type AnnualRow = CategoryAnnualRow | RetirementAnnualRow;

export type AccountRow = {
  id: number;
  institution: string;
  accountLabel: string;
  ownerName: string | null;
  ownerPersonId: number | null;
  ownershipType: string;
  beginningBalance: number;
  totalContributions: number;
  yearlyGainLoss: number;
  endingBalance: number;
  annualReturnPct: number | null;
  employerContributions: number;
  fees: number;
  distributions: number;
  rollovers: number;
  parentCategory: string;
  accountType: string | null;
  subType: string | null;
  isActive: boolean;
  performanceAccountId: number | null;
  displayOrder: number;
  year: number;
  /** Roth basis (account_basis, exact-year match) — null when the category
   *  doesn't track Roth basis (HSA/brokerage) or no row exists for this
   *  year yet. See tracksRothBasis() in lib/config/account-types.ts. */
  contributionBasis: number | null;
  conversionBasis: number | null;
  latestConversionYear: number | null;
  /** Each person's Roth basis for this account and year (a joint-labeled
   *  account can hold two people's Roth); the fields above are the total. */
  basisByOwner?: {
    ownerPersonId: number;
    ownerName: string | null;
    contributionBasis: number;
    conversionBasis: number;
    latestConversionYear: number | null;
    /** False when no basis row exists yet for this person and year. */
    recorded?: boolean;
    /** The stored figures below zero that read as 0 (`readStoredRothBasis`). */
    belowZero?: BasisBelowZero;
  }[];
  /** Reconciliation checks (lib/pure/investments/performance-checks.ts). */
  checks?: PerfCheck[];
  /** The household's note, still-estimated figures, accepted gaps. */
  note?: string | null;
  estimatedFields?: PerfField[];
  acceptedChecks?: AcceptedChecks;
};

export type MasterAccount = {
  id: number;
  institution: string;
  accountLabel: string;
  ownerName: string | null;
  ownerPersonId: number | null;
  ownershipType: string;
  parentCategory: string;
  accountType: string;
  isActive: boolean;
  displayOrder: number;
  costBasis?: string;
};

export type EditableCellProps = {
  value: number;
  formatter: (v: number) => string;
  isEditing: boolean;
  editValue: string;
  onStartEdit: () => void;
  onEditValueChange: (v: string) => void;
  onSaveEdit: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  className?: string;
  annotation?: React.ReactNode;
  /** The input's screen-reader name: its column and row. */
  label: string;
};

export type YearRowProps = {
  row: AnnualRow;
  accounts: AccountRow[];
  activeAccountCount?: number;
  isExpanded: boolean;
  onToggle: () => void;
  showAccounts: boolean;
  editingCell: EditingCell;
  editValue: string;
  onStartEdit: (
    type: "annual" | "account" | "master" | "basis",
    id: number,
    field: string,
    currentValue: number,
  ) => void;
  onEditValueChange: (v: string) => void;
  onSaveEdit: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  masterAccounts: MasterAccount[];
  showBasis: boolean;
  showUnrealized: boolean;
  onlyBasis: boolean;
  canEdit?: boolean;
  /** Open an account row's notes, estimates and checks. */
  onOpenNotes?: (account: AccountRow) => void;
};

export type UpdateFormRow = {
  accountPerformanceId: number;
  performanceAccountId: number | null;
  displayName: string;
  institution: string;
  parentCategory: string;
  accountType: string | null;
  subType: string | null;
  /** Beginning balance as typed (starts at the stored figure). */
  beginningBalance: string;
  /** Last year's ending for this account (part), when this year doesn't
   *  start there — from the row's `chain` check. */
  previousEnding: number | null;
  /** Employee-only portion of contributions (totalContributions - employerContributions). */
  employeeContrib: string;
  employerContributions: string;
  distributions: string;
  rollovers: string;
  fees: string;
  endingBalance: string;
  yearlyGainLoss: string;
  gainLossOverride: boolean;
  /** The household's note and still-estimated figures for this row. */
  note: string;
  estimatedFields: PerfField[];
  /** Snapshot ending balance for this account (null if no snapshot match). */
  snapshotEndingBalance: number | null;
  /** Original DB values at form open, for "was" hints. */
  original: {
    beginningBalance: number;
    employeeContrib: number;
    employerContributions: number;
    distributions: number;
    rollovers: number;
    fees: number;
    endingBalance: number;
  };
};

export type UpdatePerformanceFormProps = {
  currentYear: number;
  accountRows: AccountRow[];
  onClose: () => void;
  onSaved: () => void;
};

export type LifetimeTotals = {
  endingBalance: number;
  gains: number;
  contributions: number;
  match: number;
  fees: number;
};
